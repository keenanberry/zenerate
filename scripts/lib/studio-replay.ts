/**
 * Replay studio conversations headless, through the route's prompt, tools and
 * history handling: shared by scripts/measure-studio-rewrites.ts and
 * scripts/eval-studio.ts.
 *
 * History is kept as UI messages and converted the way the route converts it,
 * JSON round trip included, so a continuation (an answered audio card) is
 * replayed exactly as the app sends it. An in-memory stand-in replaces
 * Supabase and makeCover answers as if a cover was made, so a run writes no
 * chats or meditations and generates no images. Every model call goes
 * through AI Gateway and costs real money.
 */
import {
  convertToModelMessages,
  createIdGenerator,
  createGateway,
  isStepCount,
  streamText,
  toUIMessageStream,
  type LanguageModelUsage,
} from "ai";
import { STUDIO_SYSTEM_PROMPT } from "../../src/lib/ai/prompts";
import {
  prepareStudioStep,
  MAX_STEPS_PER_TURN,
  studioTools,
  type StudioToolContext,
  type StudioUIMessage,
} from "../../src/lib/chat/tools";
import { gatewayCost, usageLogLine, type StudioModel } from "../../src/lib/chat/model";

const generateMessageId = createIdGenerator({ prefix: "msg", size: 16 });

// The route's tools, with makeCover answering as if a cover was made: a run
// generates no images and writes nothing to Storage, and the model sees the
// same tool list and the same result shape it sees in production.
export const measuredTools = {
  ...studioTools,
  makeCover: {
    ...studioTools.makeCover,
    execute: async () => ({ coverUrl: "https://example.invalid/cover.webp", remaining: 2 }),
  },
};

export function fakeSupabase() {
  const state: Record<string, Record<string, unknown> | undefined> = {
    chats: { meditation_id: null },
    meditations: undefined,
    meditation_drafts: undefined,
  };
  const from = (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      single: async () => ({ data: state[table] ?? null, error: state[table] ? null : { message: "none" } }),
      maybeSingle: async () => ({ data: state[table] ?? null, error: null }),
      upsert: async () => ({ error: null }),
      insert: (values: Record<string, unknown>) => {
        state.meditations = { ...values, audio_path: null, status: "script_ready" };
        return { select: () => ({ single: async () => ({ data: { id: "med-1" }, error: null }) }) };
      },
      update: (values: Record<string, unknown>) => {
        state[table] = { ...(state[table] ?? {}), ...values };
        return { eq: async () => ({ error: null }) };
      },
    };
    return chain;
  };
  return { from } as unknown as StudioToolContext["supabase"];
}

/** A fresh tool context over its own in-memory database: one per conversation. */
export function replayContext(): StudioToolContext {
  return { supabase: fakeSupabase(), userId: "u", chatId: "c" };
}

/** What one request to the Gateway carried, without the prompt text. */
export type Wire = {
  status: number;
  /** The Gateway model id (the ai-language-model-id header). */
  model: string | null;
  /** providerOptions.anthropic: thinking, effort, disableParallelToolUse, fallbacks. */
  anthropic: unknown;
  /** The system prompt's cache breakpoint. */
  systemCache: unknown;
  toolChoice: unknown;
  tools: string[];
  /** Each message as role:part+part, e.g. "assistant:reasoning+tool-call". */
  messages: string[];
  error?: string;
};

type WireBody = {
  providerOptions?: { anthropic?: unknown };
  toolChoice?: unknown;
  tools?: { name?: string; type?: string }[];
  prompt?: {
    role: string;
    content: string | { type: string }[];
    providerOptions?: { anthropic?: { cacheControl?: unknown } };
  }[];
};

function recordingFetch(log: Wire[]): typeof fetch {
  return async (input, init) => {
    const response = await fetch(input, init);
    const body = JSON.parse(String(init?.body ?? "{}")) as WireBody;
    const headers = new Headers(init?.headers);
    const prompt = body.prompt ?? [];
    log.push({
      status: response.status,
      model: headers.get("ai-language-model-id"),
      anthropic: body.providerOptions?.anthropic,
      systemCache: prompt.find((m) => m.role === "system")?.providerOptions?.anthropic?.cacheControl,
      toolChoice: body.toolChoice,
      tools: (body.tools ?? []).map((t) => t.name ?? t.type ?? "?"),
      messages: prompt
        .filter((m) => m.role !== "system")
        .map((m) => `${m.role}:${typeof m.content === "string" ? "text" : m.content.map((c) => c.type).join("+")}`),
      ...(!response.ok && { error: await response.clone().text() }),
    });
    return response;
  };
}

/** One turn as scripts/measure-studio-rewrites.ts reports it. */
export type Turn = {
  prompt: string;
  continuation: boolean;
  error: string | null;
  writes: number;
  lengths: number[]; // minutes per writeScript
  target: number | null;
  tools: string[];
  details: unknown[];
  /** setDetails calls the schema rejected (bad tags, missing fields). */
  toolErrors: string[];
  droppedMarkers: number;
  unknownSounds: string[];
  /** Text of the turn's last step: what the person reads after the tool chips. */
  closing: string;
  /** finishReason of each step; "tool-calls" last means the step limit cut the turn. */
  finish: string[];
  /** Thinking blocks the API dropped from the history, and why. */
  inputTransformations: unknown[];
  warnings: string[];
  usage: ReturnType<typeof usageLogLine> | null;
  /** Seconds to the first script character in the canvas, and to the first chat text. */
  firstCanvas: number | null;
  firstText: number | null;
  seconds: number;
  wire: Wire[];
  script: string | null;
};

/**
 * What the evals need beyond Turn, kept apart so measure-studio-rewrites.ts
 * prints exactly the Turn it always has.
 */
export type TurnExtras = {
  /** Every writeScript in the turn, in order: the first draft is scripts[0]. */
  scripts: string[];
  /** The turn's total token usage, for any model. */
  usage: LanguageModelUsage | null;
  /** What the Gateway says the turn cost (gatewayCost); null when no step carried one. */
  gatewayCostUsd: number | null;
};

/** Provider options as streamText takes them (the type `ai` does not export by name). */
export type ProviderOptions = NonNullable<Parameters<typeof streamText>[0]["providerOptions"]>;

/** A user prompt, or the audio card answered "started" on the last message. */
export type Step = string | { answer: "started" };

/** How a turn calls the model: production's settings for a studio model, portable ones for any other. */
export type ReplaySettings = {
  /** The Gateway model id. */
  modelId: string;
  /** Set for the studio's own models: Turn.usage is then filled at list price. */
  studioModel: StudioModel | null;
  providerOptions: ProviderOptions;
  /** On the system prompt: the Anthropic cache breakpoint, or nothing. */
  systemProviderOptions?: ProviderOptions;
  /** prepareStudioStep's narrowTools. */
  narrowTools: boolean;
};

function answerCard(last: StudioUIMessage): StudioUIMessage {
  return {
    ...last,
    parts: last.parts.map((part) =>
      part.type === "tool-offerAudio" && part.state === "input-available"
        ? {
            ...part,
            state: "output-available" as const,
            output: { outcome: "started" as const, voice: "voice-1", ambience: part.input?.ambience ?? "none" },
          }
        : part,
    ),
  } as StudioUIMessage;
}

/**
 * Run one turn of a conversation: `history` is the stored chat and is
 * replaced with the turn's result, as the route stores it.
 */
export async function runTurn(
  history: StudioUIMessage[],
  step: Step,
  ctx: StudioToolContext,
  settings: ReplaySettings,
): Promise<{ turn: Turn; extras: TurnExtras }> {
  const continuation = typeof step !== "string";
  const last = history.at(-1);
  if (continuation && (!last || last.role !== "assistant")) throw new Error("nothing to continue");
  const incoming: StudioUIMessage = continuation
    ? answerCard(last!)
    : { id: generateMessageId(), role: "user", parts: [{ type: "text", text: step }] };
  // As the route: a continuation replaces the stored last message.
  const messages = continuation ? [...history.slice(0, -1), incoming] : [...history, incoming];

  const wire: Wire[] = [];
  const gateway = createGateway({ fetch: recordingFetch(wire) });

  const started = Date.now();
  const since = () => Math.round((Date.now() - started) / 100) / 10;
  let error: string | null = null;
  let final: StudioUIMessage[] = messages;
  let firstCanvas: number | null = null;
  let firstText: number | null = null;
  const writeCalls = new Set<string>();

  const result = streamText({
    model: gateway(settings.modelId),
    instructions: {
      role: "system",
      content: STUDIO_SYSTEM_PROMPT,
      ...(settings.systemProviderOptions && { providerOptions: settings.systemProviderOptions }),
    },
    messages: await convertToModelMessages(messages, { tools: studioTools, ignoreIncompleteToolCalls: true }),
    tools: measuredTools,
    toolsContext: { writeScript: ctx, setDetails: ctx, makeCover: ctx },
    stopWhen: isStepCount(MAX_STEPS_PER_TURN),
    prepareStep: (step) => prepareStudioStep(step, { narrowTools: settings.narrowTools }),
    maxOutputTokens: 8000,
    providerOptions: settings.providerOptions,
  });

  const stream = toUIMessageStream({
    stream: result.stream,
    originalMessages: messages,
    generateMessageId,
    // Also called for a tool error the model can retry, so not fatal here;
    // those are counted from the steps below.
    onError: (e) => (e instanceof Error ? e.message : String(e)),
    onEnd: ({ messages: m }) => {
      final = m;
    },
  });
  const reader = stream.getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    const chunk = next.value;
    if (chunk.type === "tool-input-start" && chunk.toolName === "writeScript") writeCalls.add(chunk.toolCallId);
    // The canvas shows the script once its first characters arrive.
    if (
      firstCanvas === null &&
      chunk.type === "tool-input-delta" &&
      writeCalls.has(chunk.toolCallId) &&
      canvasStarted(chunk.toolCallId, chunk.inputTextDelta)
    ) {
      firstCanvas = since();
    }
    if (firstText === null && chunk.type === "text-delta" && chunk.delta.trim()) firstText = since();
  }

  // The stored copy is JSON, as in chat_messages.
  history.splice(0, history.length, ...(JSON.parse(JSON.stringify(final)) as StudioUIMessage[]));

  let steps: Awaited<typeof result.steps> = [];
  let usage: LanguageModelUsage | null = null;
  try {
    steps = await result.steps;
    usage = await result.totalUsage;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  const calls = steps.flatMap((s) => s.toolCalls);
  const writeResults = steps.flatMap((s) =>
    s.toolResults
      .filter((r) => r.toolName === "writeScript")
      .map((r) => r.output as { estimatedSeconds: number; targetSeconds: number; droppedMarkers: number; unknownSounds: string[] }),
  );
  const writeInputs = calls.filter((c) => c.toolName === "writeScript").map((c) => (c.input as { script: string }).script);
  const toolErrors = steps.flatMap((s) =>
    s.content.flatMap((p) => (p.type === "tool-error" ? [`${p.toolName}: ${String(p.error).slice(0, 200)}`] : [])),
  );
  const turn: Turn = {
    prompt: typeof step === "string" ? step : "[card answered: started]",
    continuation,
    error,
    writes: writeInputs.length,
    lengths: writeResults.map((r) => Math.round((r.estimatedSeconds / 60) * 100) / 100),
    target: writeResults.at(-1) ? writeResults.at(-1)!.targetSeconds / 60 : null,
    tools: calls.map((c) => c.toolName),
    details: calls.filter((c) => c.toolName === "setDetails").map((c) => c.input),
    toolErrors,
    droppedMarkers: writeResults.reduce((n, r) => n + r.droppedMarkers, 0),
    unknownSounds: writeResults.flatMap((r) => r.unknownSounds),
    closing: steps.at(-1)?.text.trim() ?? "",
    finish: steps.map((s) => s.finishReason),
    inputTransformations: steps.flatMap(
      (s) => ((s.providerMetadata?.anthropic as { inputTransformations?: unknown[] } | undefined)?.inputTransformations ?? []),
    ),
    warnings: steps.flatMap((s) => (s.warnings ?? []).map((w) => JSON.stringify(w))),
    usage: usage && settings.studioModel ? usageLogLine(settings.studioModel, usage, steps) : null,
    firstCanvas,
    firstText,
    seconds: since(),
    wire,
    script: writeInputs.at(-1) ?? null,
  };
  return { turn, extras: { scripts: writeInputs, usage, gatewayCostUsd: gatewayCost(steps) } };
}

// Deltas can split `"script":"` across chunks; keep a little of each call's input.
const inputSoFar = new Map<string, string>();
function canvasStarted(id: string, delta: string): boolean {
  const text = (inputSoFar.get(id) ?? "") + delta;
  inputSoFar.set(id, text.slice(-40));
  return /"script"\s*:\s*"./.test(text);
}
