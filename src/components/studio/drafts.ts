import type { StudioUIMessage } from "@/lib/chat/tools";
import type { Tag } from "@/lib/meditation/tags";
import { CHAT_LENGTH_LIMIT_CODE, DAILY_CHAT_LIMIT_CODE } from "@/lib/ai/quota";
import { STREAM_FAILURE_TEXT } from "@/lib/chat/stream-errors";

export type StudioPart = StudioUIMessage["parts"][number];
export type WriteScriptPart = Extract<StudioPart, { type: "tool-writeScript" }>;
export type SetDetailsPart = Extract<StudioPart, { type: "tool-setDetails" }>;

/** One `writeScript` call as the canvas and the chat chips see it. */
export type Draft = {
  toolCallId: string;
  /** 1-based, counting only drafts that saved or are still being written. */
  number: number;
  script: string;
  durationMinutes: number | null;
  /** Written and saved by the server. Anything else is not yet a saved script. */
  saved: boolean;
  /** Still arriving from the model. */
  streaming: boolean;
  estimate: { estimatedSeconds: number; targetSeconds: number; withinTarget: boolean } | null;
};

export type Details = { title: string; tags: Tag[] };

/**
 * While the script streams, its last line can be a marker cut mid-way
 * (`*[PAU`), which the parser would read as speech or drop and then flash
 * back as a marker. Hold that line back until it is complete.
 */
export function trimPartialLine(script: string): string {
  const cut = script.lastIndexOf("\n");
  const last = script.slice(cut + 1).trim();
  if (!last.startsWith("*")) return script;
  return cut === -1 ? "" : script.slice(0, cut);
}

function isWriteScript(part: StudioPart): part is WriteScriptPart {
  return part.type === "tool-writeScript";
}

/**
 * Every draft in the conversation, oldest first: one per assistant message.
 * A call that failed (`output-error`, say the server refused during a render)
 * saved nothing, so it gets no number and never reaches the canvas.
 *
 * A message can write more than once: writeScript asks for one rewrite when
 * the first write misses its length or pacing (src/lib/chat/tools.ts), and
 * the agent fixes malformed markers the same way. The person made one
 * request, so they see one draft: the message's last write stands for it,
 * and the writes it replaced get no number and no chip.
 */
export function collectDrafts(messages: StudioUIMessage[]): Draft[] {
  const drafts: Draft[] = [];
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    const part = message.parts.findLast(isDraftWrite);
    if (!part) continue;
    const streaming = part.state === "input-streaming";
    const raw = part.input?.script ?? "";
    const output = part.state === "output-available" ? part.output : null;
    drafts.push({
      toolCallId: part.toolCallId,
      number: drafts.length + 1,
      script: streaming ? trimPartialLine(raw) : raw,
      durationMinutes: part.input?.durationMinutes ?? null,
      saved: output !== null,
      streaming,
      estimate: output
        ? {
            estimatedSeconds: output.estimatedSeconds,
            targetSeconds: output.targetSeconds,
            withinTarget: output.withinTarget,
          }
        : null,
    });
  }
  return drafts;
}

/** A writeScript that saved, or still may: the ones that count as a draft. */
function isDraftWrite(part: StudioPart): part is WriteScriptPart {
  if (!isWriteScript(part)) return false;
  return (
    part.state !== "output-error" &&
    part.state !== "approval-requested" &&
    part.state !== "approval-responded" &&
    part.state !== "output-denied"
  );
}

/** The title and tags from the newest `setDetails` that ran. */
export function latestDetails(messages: StudioUIMessage[]): Details | null {
  for (let m = messages.length - 1; m >= 0; m--) {
    const parts = messages[m].parts;
    for (let p = parts.length - 1; p >= 0; p--) {
      const part = parts[p];
      if (part.type === "tool-setDetails" && part.state === "output-available") {
        return { title: part.output.title, tags: part.output.tags };
      }
    }
  }
  return null;
}

/**
 * The meditation this chat writes to: the one its latest finished
 * writeScript reported, else the one the chat was loaded with. A chat that
 * loads with no meditation but scripts in its history made one that has
 * since been deleted (the chat outlives it, unlinked), so the ids in that
 * history lead nowhere; the next script makes a new meditation.
 */
export function currentMeditationId(
  messages: StudioUIMessage[],
  initialMessages: StudioUIMessage[],
  initialMeditationId: string | null,
): string | null {
  const deleted = new Set(initialMeditationId === null ? writtenIds(initialMessages) : []);
  return writtenIds(messages).findLast((id) => !deleted.has(id)) ?? initialMeditationId;
}

function writtenIds(messages: StudioUIMessage[]): string[] {
  return messages.flatMap((m) =>
    m.parts.flatMap((part) =>
      part.type === "tool-writeScript" && part.state === "output-available"
        ? [part.output.meditationId]
        : [],
    ),
  );
}

/**
 * What the canvas and the draft chips draw for the cover:
 * - `photo`: there is a cover photo (made this session, or the row's).
 * - `expected`: no photo yet, but one is on its way: a makeCover call is
 *   running, or the live turn wrote the script or its details and the agent
 *   calls makeCover after them. A quiet tile with a spinner holds its place.
 * - `fallback`: no photo, and none is coming (makeCover failed, the turn
 *   ended without one, or the meditation loaded without one and nothing
 *   runs). The designed cover shows.
 */
export type CoverStatus = "photo" | "expected" | "fallback";

/** The cover the canvas shows; `making` while a makeCover call runs (a new photo can replace one). */
export type CoverState = { url: string | null; status: CoverStatus; making: boolean };

type MakeCoverPart = Extract<StudioPart, { type: "tool-makeCover" }>;

function running(part: MakeCoverPart): boolean {
  return part.state === "input-streaming" || part.state === "input-available";
}

/**
 * The meditation's current cover: the newest one makeCover made in this
 * session, else the one the page loaded with (`loadedUrl`, from the row).
 * Covers in the loaded history are never used: the row already reflects the
 * newest, or something later (a backfill), or the meditation is gone.
 * `live` is whether a turn is in flight: a makeCover left without a result
 * by a turn that ended is not running, and no cover is expected after it.
 */
export function currentCover(
  messages: StudioUIMessage[],
  initialMessages: StudioUIMessage[],
  loadedUrl: string | null,
  initialMeditationId: string | null,
  live: boolean,
): CoverState {
  const loaded = new Set(
    initialMessages.flatMap((m) =>
      m.parts.flatMap((part) => (part.type === "tool-makeCover" ? [part.toolCallId] : [])),
    ),
  );
  let url: string | null = null;
  let newest: MakeCoverPart | null = null;
  for (let m = messages.length - 1; m >= 0 && url === null; m--) {
    const parts = messages[m].parts;
    for (let p = parts.length - 1; p >= 0; p--) {
      const part = parts[p];
      if (part.type !== "tool-makeCover" || loaded.has(part.toolCallId)) continue;
      newest ??= part;
      if (part.state === "output-available") {
        url = part.output.coverUrl;
        break;
      }
    }
  }
  url ??= loadedUrl;
  const making = live && newest !== null && running(newest);
  if (url) return { url, status: "photo", making };
  if (making || (live && turnAwaitsCover(messages, initialMessages, initialMeditationId))) {
    return { url: null, status: "expected", making };
  }
  return { url: null, status: "fallback", making: false };
}

/**
 * Whether the live turn (everything after the newest request) will call
 * makeCover and has not yet. Only two turns do: the one whose writeScript
 * makes the meditation (there was none before the turn; from its first
 * streamed line), and one whose saved writeScript carries the server's
 * `cover` request (a revision of a meditation whose cover never landed,
 * which the server bounds). A rename, or any other revision, makes no
 * cover. A makeCover in the turn that has ended (made or failed) means no
 * other is coming.
 */
function turnAwaitsCover(
  messages: StudioUIMessage[],
  initialMessages: StudioUIMessage[],
  initialMeditationId: string | null,
): boolean {
  const start = messages.findLastIndex((m) => m.role === "user") + 1;
  const creates =
    currentMeditationId(messages.slice(0, start), initialMessages, initialMeditationId) === null;
  let awaits = false;
  for (const message of messages.slice(start)) {
    for (const part of message.parts) {
      if (part.type === "tool-makeCover") return false;
      if (!isWriteScript(part)) continue;
      if (part.state === "output-available") awaits ||= creates || part.output.cover !== undefined;
      else if (part.state === "input-streaming" || part.state === "input-available") awaits ||= creates;
    }
  }
  return awaits;
}

/**
 * Whether the "Make the audio" and "Change something" replies sit under the
 * latest message: it is the agent's finished reply, it saved a draft, and it
 * did not already bring up the audio card. Anything the person sends after
 * it makes it no longer the latest, which takes the replies away.
 */
export function showsQuickReplies(messages: StudioUIMessage[], live: boolean): boolean {
  const last = messages.at(-1);
  if (live || last?.role !== "assistant") return false;
  return (
    last.parts.some((p) => isWriteScript(p) && p.state === "output-available") &&
    !last.parts.some((p) => p.type === "tool-offerAudio")
  );
}

/** "10 min", or "1 h 5 min" past an hour. Estimates round to the minute. */
export function minutesLabel(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${minutes / 60} h`;
}

/** A failed chat request, as the studio shows it. */
export type ChatError =
  /** The per-user daily ceiling: an expected outcome, shown as a notice. */
  | { kind: "limit"; resetsAt: string | null }
  /** The chat has reached its length cap: also expected, shown as a notice. */
  | { kind: "full" }
  /** Anything else: one calm line and a way to try again. */
  | { kind: "failure"; message: string };

/**
 * Read a failed request. The transport puts the response body in `message`,
 * which for /api/chat is `{ "error": "...", "code"?: "..." }`, and the status
 * in `statusCode`. The ceiling and the length cap are told apart by their
 * status and code, never by their sentence.
 */
export function describeChatError(error: Error & { statusCode?: number }): ChatError {
  let message = error.message;
  type Body = { error?: unknown; code?: unknown; resetsAt?: unknown };
  let body: Body | null = null;
  try {
    const parsed: unknown = JSON.parse(error.message);
    if (parsed && typeof parsed === "object") body = parsed as Body;
  } catch {
    // Not JSON: a stream error carries the route's own sentence already.
  }
  if (error.statusCode === 429 && body?.code === DAILY_CHAT_LIMIT_CODE) {
    const resetsAt = typeof body.resetsAt === "string" ? body.resetsAt : null;
    return { kind: "limit", resetsAt };
  }
  if (error.statusCode === 409 && body?.code === CHAT_LENGTH_LIMIT_CODE) return { kind: "full" };
  if (typeof body?.error === "string") message = body.error;
  if (!message || message.startsWith("{") || message.length > 200) {
    message = STREAM_FAILURE_TEXT;
  }
  return { kind: "failure", message };
}

function dayKey(date: Date, timeZone?: string): string {
  return date.toLocaleDateString("en-CA", { timeZone });
}

/**
 * When the studio opens again after the daily ceiling, as a sentence. The
 * ceiling is a rolling 24 hours, so the next turn can free up later today
 * or tomorrow. `locale` and `timeZone` are the reader's own unless a test
 * pins them.
 */
export function chatLimitResetLine(
  resetsAt: string | null,
  now: Date = new Date(),
  { locale, timeZone }: { locale?: string; timeZone?: string } = {},
): string {
  const at = resetsAt ? new Date(resetsAt) : null;
  if (!at || Number.isNaN(at.getTime())) return "You can send more within 24 hours.";
  if (at.getTime() <= now.getTime()) return "You can send more now.";
  const time = at.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit", timeZone });
  if (dayKey(at, timeZone) === dayKey(now, timeZone)) return `You can send more from ${time}.`;
  return `You can send more tomorrow from ${time}.`;
}

/**
 * Whether the ceiling's notice should offer the audio card itself: there is
 * a saved script and no audio card has come up since it, so the "Make the
 * audio" reply was the way forward, and at the ceiling that reply is a chat
 * message that cannot be sent.
 */
export function offersAudioAtLimit(messages: StudioUIMessage[]): boolean {
  let saved = false;
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (isWriteScript(part) && part.state === "output-available") saved = true;
      else if (part.type === "tool-offerAudio") saved = false;
    }
  }
  return saved;
}

/**
 * The text parts of an assistant message that answer an audio card the
 * person started: the agent's "your audio is on its way". The card is the
 * source of truth for the render, so the studio hides these once the card
 * shows the render failed, rather than leave a line that contradicts it.
 */
export function audioStartedReplies(message: StudioUIMessage): Set<number> {
  const indexes = new Set<number>();
  if (message.role !== "assistant") return indexes;
  let afterStart = false;
  message.parts.forEach((part, i) => {
    if (part.type === "tool-offerAudio") {
      afterStart = part.state === "output-available" && part.output.outcome === "started";
    } else if (part.type === "text" && afterStart) {
      indexes.add(i);
    } else if (part.type.startsWith("tool-")) {
      afterStart = false;
    }
  });
  return indexes;
}

/**
 * How many more covers the meditation may have, from the newest makeCover
 * result in the chat (each result carries the count left after it), or
 * null when no cover was made here, so nothing is claimed about the count.
 */
export function coversLeft(messages: StudioUIMessage[]): number | null {
  for (let m = messages.length - 1; m >= 0; m--) {
    const parts = messages[m].parts;
    for (let p = parts.length - 1; p >= 0; p--) {
      const part = parts[p];
      if (part.type === "tool-makeCover" && part.state === "output-available") {
        return part.output.remaining;
      }
    }
  }
  return null;
}
