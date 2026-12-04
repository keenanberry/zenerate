import { describe, expect, it } from "vitest";
import { convertToModelMessages, type ModelMessage } from "ai";
import {
  SUPERSEDED_SCRIPT,
  contextChars,
  studioContextMessages,
  withCacheBreakpoints,
} from "./context";
import { studioTools, writeScriptInput, type StudioUIMessage } from "./tools";

const SCRIPT_1 = "First draft. ".repeat(500);
const SCRIPT_2 = "Second draft. ".repeat(500);
const SCRIPT_3 = "Third draft. ".repeat(500);

function user(id: string, text: string): StudioUIMessage {
  return { id, role: "user", parts: [{ type: "text", text }] };
}

function wrote(id: string, callId: string, script: string, reasoning = "Plan the arc."): StudioUIMessage {
  return {
    id,
    role: "assistant",
    parts: [
      { type: "step-start" },
      { type: "reasoning", text: reasoning, state: "done" },
      {
        type: "tool-writeScript",
        toolCallId: callId,
        state: "output-available",
        input: { durationMinutes: 10, script },
        output: { withinTarget: true, issues: [] },
      },
      { type: "step-start" },
      { type: "text", text: "Here it is.", state: "done" },
    ],
  } as StudioUIMessage;
}

function scriptsOf(messages: StudioUIMessage[]) {
  return messages.flatMap((m) =>
    m.parts.flatMap((p) => (p.type === "tool-writeScript" ? [(p.input as { script: string }).script] : [])),
  );
}

describe("studioContextMessages", () => {
  const chat = [
    user("u1", "10 minutes to unwind"),
    wrote("a1", "call-1", SCRIPT_1),
    user("u2", "Make it warmer"),
    wrote("a2", "call-2", SCRIPT_2),
    user("u3", "Shorter intro please"),
  ];

  it("sends only the latest saved script in full, earlier ones as a stub of the same shape", () => {
    const sent = studioContextMessages(chat);
    expect(scriptsOf(sent)).toEqual([SUPERSEDED_SCRIPT, SCRIPT_2]);
    const stub = sent[1].parts.find((p) => p.type === "tool-writeScript")!;
    expect(stub).toMatchObject({ toolCallId: "call-1", input: { durationMinutes: 10, script: SUPERSEDED_SCRIPT } });
    // Its result is kept: the model still sees what happened.
    expect(stub).toMatchObject({ state: "output-available", output: { withinTarget: true } });
  });

  it("passes the tool's own input schema once stubbed", () => {
    const stub = studioContextMessages(chat)[1].parts.find((p) => p.type === "tool-writeScript")!;
    expect(writeScriptInput.safeParse((stub as { input: unknown }).input).success).toBe(true);
  });

  it("changes nothing it was given: the stored chat keeps every script", () => {
    const before = JSON.stringify(chat);
    studioContextMessages(chat);
    expect(JSON.stringify(chat)).toBe(before);
    expect(scriptsOf(chat)).toEqual([SCRIPT_1, SCRIPT_2]);
  });

  it("drops reasoning before the current turn and keeps it in the turn", () => {
    const continued = wrote("a3", "call-3", SCRIPT_3, "Trim the opening.");
    const sent = studioContextMessages([...chat, continued]);
    const reasoning = sent.flatMap((m) => m.parts.filter((p) => p.type === "reasoning").map(() => m.id));
    expect(reasoning).toEqual(["a3"]);
  });

  it("leaves the current turn as stored, and reads the latest script only from before it", () => {
    // A continuation: the turn's assistant message, which wrote a newer
    // script, is still running. Its thinking was made with SCRIPT_2 in
    // full, so SCRIPT_2 stays in full.
    const continued = wrote("a3", "call-3", SCRIPT_3);
    const sent = studioContextMessages([...chat, continued]);
    expect(scriptsOf(sent)).toEqual([SUPERSEDED_SCRIPT, SCRIPT_2, SCRIPT_3]);
    expect(sent.at(-1)).toBe(continued);
  });

  it("keeps the latest script that saved, not a later write that failed", () => {
    const failed: StudioUIMessage = {
      id: "a3",
      role: "assistant",
      parts: [
        {
          type: "tool-writeScript",
          toolCallId: "call-3",
          state: "output-error",
          input: { durationMinutes: 10, script: SCRIPT_3 },
          errorText: "Invalid input",
        },
        { type: "text", text: "Something went wrong." },
      ],
    } as StudioUIMessage;
    const sent = studioContextMessages([...chat.slice(0, 4), failed, user("u4", "Try again")]);
    expect(scriptsOf(sent)).toEqual([SUPERSEDED_SCRIPT, SCRIPT_2, SUPERSEDED_SCRIPT]);
  });

  it("drops a message left with nothing but its step markers", () => {
    const onlyThinking: StudioUIMessage = {
      id: "a0",
      role: "assistant",
      parts: [{ type: "step-start" }, { type: "reasoning", text: "Hmm.", state: "done" }],
    } as StudioUIMessage;
    const sent = studioContextMessages([user("u1", "hi"), onlyThinking, user("u2", "hello?")]);
    expect(sent.map((m) => m.id)).toEqual(["u1", "u2"]);
  });

  it("is what the model is sent, and is much shorter than the stored chat", async () => {
    const stored = await convertToModelMessages(chat, { tools: studioTools, ignoreIncompleteToolCalls: true });
    const sent = await convertToModelMessages(studioContextMessages(chat), {
      tools: studioTools,
      ignoreIncompleteToolCalls: true,
    });
    expect(contextChars(stored) - contextChars(sent)).toBeGreaterThan(SCRIPT_1.length - SUPERSEDED_SCRIPT.length - 100);
    expect(JSON.stringify(sent)).not.toContain("First draft.");
  });
});

const BREAKPOINT = { anthropic: { cacheControl: { type: "ephemeral" } } };

function marked(messages: ModelMessage[]) {
  return messages.flatMap((m, i) => (m.providerOptions?.anthropic?.cacheControl ? [i] : []));
}

describe("withCacheBreakpoints", () => {
  const turn: ModelMessage[] = [
    { role: "user", content: [{ type: "text", text: "10 minutes to unwind" }] },
    { role: "assistant", content: [{ type: "text", text: "Here it is." }] },
    { role: "user", content: [{ type: "text", text: "Make it warmer" }] },
  ];

  it("marks the newest message and the user message before it", () => {
    const out = withCacheBreakpoints(turn);
    expect(marked(out)).toEqual([0, 2]);
    expect(out[2].providerOptions).toEqual(BREAKPOINT);
  });

  it("marks only the newest message when it is the first", () => {
    expect(marked(withCacheBreakpoints(turn.slice(0, 1)))).toEqual([0]);
  });

  it("moves with each step instead of piling up, staying within Anthropic's four", () => {
    // Step 0 of a turn, then the step after a tool round, as prepareStep
    // hands back the previous step's (already marked) messages.
    const step0 = withCacheBreakpoints(turn);
    const step1 = withCacheBreakpoints([
      ...step0,
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: "c1", toolName: "writeScript", input: { durationMinutes: 10, script: "x" } }],
      },
      {
        role: "tool",
        content: [
          { type: "tool-result", toolCallId: "c1", toolName: "writeScript", output: { type: "json", value: { ok: true } } },
        ],
      },
    ]);
    // The latest user message (this turn's start) and the newest tool result;
    // with the system prompt's, three breakpoints in all.
    expect(marked(step1)).toEqual([2, 4]);
  });

  it("keeps a message's other provider options, and does not change what it was given", () => {
    const withOther: ModelMessage[] = [
      { role: "user", content: "hi", providerOptions: { anthropic: { other: 1 }, gateway: { x: 2 } } },
    ];
    const before = JSON.stringify(withOther);
    const [out] = withCacheBreakpoints(withOther);
    expect(out.providerOptions).toEqual({
      anthropic: { other: 1, cacheControl: { type: "ephemeral" } },
      gateway: { x: 2 },
    });
    expect(JSON.stringify(withOther)).toBe(before);
    const [cleared] = withCacheBreakpoints([out, { role: "user", content: "again" }, { role: "user", content: "more" }]);
    expect(cleared.providerOptions).toEqual({ anthropic: { other: 1 }, gateway: { x: 2 } });
  });
});

describe("contextChars", () => {
  it("counts text, tool inputs and tool outputs", () => {
    const messages: ModelMessage[] = [
      { role: "user", content: "abcd" },
      {
        role: "assistant",
        content: [
          { type: "text", text: "12345" },
          { type: "tool-call", toolCallId: "c1", toolName: "writeScript", input: { s: "xy" } },
        ],
      },
      {
        role: "tool",
        content: [{ type: "tool-result", toolCallId: "c1", toolName: "writeScript", output: { type: "text", value: "ok" } }],
      },
    ];
    const toolResult = JSON.stringify({ type: "text", value: "ok" }).length;
    expect(contextChars(messages)).toBe(4 + 5 + JSON.stringify({ s: "xy" }).length + toolResult);
  });
});
