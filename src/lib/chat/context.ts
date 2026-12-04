import type { ModelMessage } from "ai";
import type { StudioUIMessage } from "./tools";

/**
 * What the model is sent of a chat, as opposed to what is stored and shown.
 * Every step of every turn re-sends the whole history, so what goes in it is
 * what a long chat costs (ZEN-37). Nothing here changes the saved chat.
 */

/** The `script` an earlier, replaced draft is sent with in place of its text. */
export const SUPERSEDED_SCRIPT =
  "[An earlier draft, replaced by a later writeScript call. Only the latest script is current.]";

const CACHE_BREAKPOINT = { anthropic: { cacheControl: { type: "ephemeral" } } } as const;

type Part = StudioUIMessage["parts"][number];
type WriteScriptPart = Extract<Part, { type: "tool-writeScript" }>;

function isWriteScript(part: Part): part is WriteScriptPart {
  return part.type === "tool-writeScript";
}

/**
 * The chat as the model should see it. Only messages before the current
 * turn (everything before the latest user message) change:
 *
 * - Every writeScript but the latest one that saved is sent with its script
 *   replaced by SUPERSEDED_SCRIPT, keeping `durationMinutes`, so the tool
 *   call keeps its input's shape. A script is up to 30,000 characters, and
 *   a chat of rewrites otherwise re-sends every draft on every step.
 * - Their reasoning parts are dropped. Sonnet 5.5 checks that the history
 *   before each thinking block is unchanged since the block was made, and
 *   replacing an old script is such a change; dropping every thinking block
 *   before the current turn (a leading run) is allowed. It also stops
 *   re-sending old reasoning, which is billed as input.
 *
 * The current turn is left as stored: a continuation (the audio card's
 * answer) goes back with its thinking intact, and which script counts as
 * latest is read only from before it, so the history its thinking was made
 * with is the history sent now.
 */
export function studioContextMessages(messages: StudioUIMessage[]): StudioUIMessage[] {
  const turnStart = messages.findLastIndex((m) => m.role === "user");
  const before = turnStart === -1 ? messages.length : turnStart;

  let latest: string | null = null;
  for (const message of messages.slice(0, before)) {
    for (const part of message.parts) {
      if (isWriteScript(part) && part.state === "output-available") latest = part.toolCallId;
    }
  }

  const out: StudioUIMessage[] = [];
  messages.forEach((message, i) => {
    if (i >= before) {
      out.push(message);
      return;
    }
    const parts = message.parts.flatMap((part): Part[] => {
      if (part.type === "reasoning") return [];
      if (isWriteScript(part) && part.toolCallId !== latest && typeof part.input === "object" && part.input) {
        return [{ ...part, input: { ...part.input, script: SUPERSEDED_SCRIPT } } as WriteScriptPart];
      }
      return [part];
    });
    // A message that was only reasoning would go out empty.
    if (parts.some((p) => p.type !== "step-start")) out.push({ ...message, parts });
  });
  return out;
}

function withoutBreakpoint(message: ModelMessage): ModelMessage {
  const anthropic = message.providerOptions?.anthropic;
  if (!anthropic || !("cacheControl" in anthropic)) return message;
  const rest = { ...anthropic };
  delete rest.cacheControl;
  return { ...message, providerOptions: { ...message.providerOptions, anthropic: rest } } as ModelMessage;
}

function withBreakpoint(message: ModelMessage): ModelMessage {
  return {
    ...message,
    providerOptions: {
      ...message.providerOptions,
      anthropic: { ...message.providerOptions?.anthropic, ...CACHE_BREAKPOINT.anthropic },
    },
  } as ModelMessage;
}

/**
 * The messages for one model call, with Anthropic cache breakpoints on the
 * newest message and on the latest user message before it. With the one on
 * the system prompt that is three, under Anthropic's limit of four.
 *
 * - The newest message: each step writes the history up to it to the cache,
 *   so the next step, which re-sends all of it plus one tool round, reads it
 *   at a tenth of the price.
 * - The latest user message before it: the point the previous turn (or the
 *   previous step) already wrote. A cache read looks back only about 20
 *   blocks from a breakpoint, and a turn of six steps can add nearly that
 *   many, so this one lands on the earlier write exactly.
 *
 * For `prepareStep`, which hands back the previous step's messages: a
 * breakpoint set on an earlier step is removed, so they never pile up.
 */
export function withCacheBreakpoints(messages: ModelMessage[]): ModelMessage[] {
  const last = messages.length - 1;
  const anchor = messages.findLastIndex((m, i) => i < last && m.role === "user");
  return messages.map((message, i) =>
    i === last || i === anchor ? withBreakpoint(withoutBreakpoint(message)) : withoutBreakpoint(message),
  );
}

/**
 * How much text the model is sent for this history, in characters: text,
 * reasoning, tool inputs and tool outputs, roughly four to a token. What the
 * chat's length cap (MAX_CHAT_CONTEXT_CHARS) is measured in.
 */
export function contextChars(messages: ModelMessage[]): number {
  let total = 0;
  for (const message of messages) {
    if (typeof message.content === "string") {
      total += message.content.length;
      continue;
    }
    for (const part of message.content) {
      switch (part.type) {
        case "text":
        case "reasoning":
          total += part.text.length;
          break;
        case "tool-call":
          total += JSON.stringify(part.input ?? null).length;
          break;
        case "tool-result":
          total += JSON.stringify(part.output ?? null).length;
          break;
        default:
          total += JSON.stringify(part).length;
      }
    }
  }
  return total;
}
