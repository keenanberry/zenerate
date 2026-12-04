import { describe, expect, it } from "vitest";
import { createGateway, streamText, type ModelMessage } from "ai";
import { STUDIO_SYSTEM_PROMPT } from "@/lib/ai/prompts";
import { studioTools, type StudioToolContext } from "./tools";
import { gatewayCost, studioModel, studioProviderOptions } from "./model";
import { withCacheBreakpoints } from "./context";

/**
 * What the Gateway provider puts on the wire for a studio turn, checked
 * without a Gateway credential: a fetch stands in for the Gateway, records
 * the request and answers with a short stream. The Gateway provider sends the
 * AI SDK call itself (prompt, tools, providerOptions) as JSON and the Gateway
 * runs the Anthropic provider on its side, so Anthropic's options are checked
 * here by their AI SDK names, not the Messages API's.
 */
async function sendTurn(env: string, messages: ModelMessage[] = [{ role: "user", content: "10 minutes to unwind" }]) {
  const requests: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const events = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "t1" },
    { type: "text-delta", id: "t1", delta: "Hello" },
    { type: "text-end", id: "t1" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: "end_turn" },
      usage: {
        inputTokens: { total: 10, noCache: 10 },
        outputTokens: { total: 1, text: 1 },
      },
      providerMetadata: { gateway: { cost: "0.0001", generationId: "gen_test" } },
    },
  ];
  const gateway = createGateway({
    apiKey: "test-key",
    fetch: async (input, init) => {
      requests.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)),
      });
      return new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(""), {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });

  // As the route builds it (src/app/api/chat/route.ts).
  const model = studioModel(env);
  const ctx = {} as StudioToolContext;
  const result = streamText({
    model: gateway(model),
    instructions: {
      role: "system",
      content: STUDIO_SYSTEM_PROMPT,
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    },
    messages,
    prepareStep: ({ messages }) => ({ messages: withCacheBreakpoints(messages) }),
    tools: studioTools,
    // No tool runs: the stand-in answers with text only.
    toolsContext: { writeScript: ctx, setDetails: ctx, makeCover: ctx },
    maxOutputTokens: 8000,
    providerOptions: studioProviderOptions(model),
  });
  await result.consumeStream();
  return { requests, steps: await result.steps };
}

describe("a studio turn through the Gateway", () => {
  it("names the Gateway model and forwards Anthropic's options untouched", async () => {
    const { requests } = await sendTurn("claude-sonnet-5-5");
    expect(requests).toHaveLength(1);
    const [{ url, headers, body }] = requests;
    expect(url).toBe("https://ai-gateway.vercel.sh/v4/ai/language-model");
    expect(headers.get("ai-language-model-id")).toBe("anthropic/claude-sonnet-5.5");
    expect(headers.get("ai-language-model-streaming")).toBe("true");
    expect(body.providerOptions).toEqual({
      gateway: { only: ["anthropic"] },
      anthropic: {
        thinking: { type: "adaptive" },
        effort: "low",
        disableParallelToolUse: true,
        fallbacks: "default",
      },
    });
    const [system] = body.prompt as { role: string; content: string; providerOptions?: unknown }[];
    expect(system).toMatchObject({ role: "system", content: STUDIO_SYSTEM_PROMPT });
    expect(system.providerOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } });
    expect((body.tools as { name: string }[]).map((t) => t.name).sort()).toEqual(
      ["makeCover", "offerAudio", "previewSounds", "setDetails", "writeScript"],
    );
    expect(body.maxOutputTokens).toBe(8000);
  });

  it("sends every tool as strict, with its strict schema", async () => {
    const { requests } = await sendTurn("claude-sonnet-5-5");
    const tools = requests[0].body.tools as {
      name: string;
      strict?: boolean;
      inputSchema: { properties: Record<string, { minLength?: number }> };
    }[];
    expect(tools.every((t) => t.strict === true)).toBe(true);
    const setDetails = tools.find((t) => t.name === "setDetails")!;
    expect(setDetails.inputSchema.properties.title).not.toHaveProperty("maxLength");
  });

  it("carries the history's cache breakpoints on the messages, as Anthropic's provider reads them", async () => {
    const { requests } = await sendTurn("claude-sonnet-5-5", [
      { role: "user", content: "10 minutes to unwind" },
      { role: "assistant", content: "Here it is." },
      { role: "user", content: "Make it warmer" },
    ]);
    const prompt = requests[0].body.prompt as { role: string; providerOptions?: unknown }[];
    const breakpoint = { anthropic: { cacheControl: { type: "ephemeral" } } };
    expect(prompt.map((m) => m.providerOptions ?? null)).toEqual([breakpoint, breakpoint, null, breakpoint]);
  });

  it("sends no refusal fallback for Sonnet 5", async () => {
    const { requests, steps } = await sendTurn("");
    expect(requests[0].headers.get("ai-language-model-id")).toBe("anthropic/claude-sonnet-5");
    expect((requests[0].body.providerOptions as { anthropic: object }).anthropic).not.toHaveProperty("fallbacks");
    // And the cost the Gateway reports comes back on the step.
    expect(gatewayCost(steps)).toBeCloseTo(0.0001);
  });
});
