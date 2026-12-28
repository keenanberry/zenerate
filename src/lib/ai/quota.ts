import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Upper bound on the text of a single chat message. A meditation request is a
 * sentence or two; this is an abuse guard, not a product limit.
 */
export const MAX_MESSAGE_CHARS = 4000;

/**
 * The longest a chat may get, in characters of what the model is sent
 * (contextChars in src/lib/chat/context.ts: text, tool inputs and outputs,
 * after earlier drafts are reduced to a stub). Past it, /api/chat refuses a
 * new message before reserving a turn or calling the model, and the studio
 * offers a new meditation.
 *
 * Every step of a turn (up to six) re-sends the whole history, and the daily
 * ceiling counts turns, not tokens, so without a cap one long chat could
 * spend the Anthropic budget on input alone. 120,000 characters is about
 * 30-35k tokens: with the system prompt and tools, a step stays far below
 * Anthropic's 100K-token long-context price tier. A step that has to write
 * that much to the cache costs about $0.09 on Sonnet ($2.50/MTok), each
 * later step reading it about $0.01, so input stays under ~$0.15 a turn even
 * at the cap; with no cache hit at all it would be ~$0.45.
 *
 * Normal use never reaches it. A meditation is about four turns and 20-30k
 * characters, the latest script included (up to 30k). With old drafts
 * stubbed, a rewrite adds a couple of thousand characters, so the cap is
 * dozens of revisions in one chat.
 */
export const MAX_CHAT_CONTEXT_CHARS = 120_000;

/**
 * The `code` of /api/chat's 409 when a chat has reached
 * MAX_CHAT_CONTEXT_CHARS. Like DAILY_CHAT_LIMIT_CODE, the studio reads the
 * status and this code, never the sentence.
 */
export const CHAT_LENGTH_LIMIT_CODE = "chat_length_limit";

export function readPositiveInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer (got "${raw}")`);
  }
  return parsed;
}

/**
 * Chat turns are not metered against any user-facing quota. This is an abuse
 * ceiling, counted in turns (one model run each; the audio card's "started"
 * continuation, tied to a reserved render, is the one run that is free): it
 * stops a stolen session or a runaway client from running up the Anthropic
 * bill, and normal use stays well under it.
 *
 * Sized for the free tier before signups open (2026-10-31; the cost model is
 * in tasks/post-ship/paid-tier.md):
 *
 *   A meditation is about four turns: the draft, a revision or two, and "make
 *   the audio" (the card's "started" continuation is free; the monthly render
 *   cap bounds it). 30 turns a day is about seven of those.
 *   Measured on claude-sonnet-5-5 (ship 47) a writing turn costs $0.02-0.04,
 *   so one account tops out near $1 a day in practice.
 *
 *   Worst case: maxOutputTokens 8000 per step, 6 steps per turn
 *   (MAX_STEPS_PER_TURN, src/lib/chat/tools.ts) at $10/MTok output -> ~$0.48
 *   a turn, ~$14 a day. Input tokens grow with the conversation and are not
 *   in that figure; MAX_CHAT_CONTEXT_CHARS bounds them.
 *
 * A paid plan would raise this per user (paid-tier.md). The Anthropic spend
 * limit stays the hard backstop.
 */
export function getDailyChatMessageLimit(): number {
  return readPositiveInt("PER_USER_DAILY_CHAT_MESSAGES", 30);
}

/**
 * Every account's turns together, per rolling 24 hours: the per-user ceiling
 * times the number of accounts is otherwise unbounded.
 *
 * Sized against the $50 monthly Anthropic spend limit, now that anyone can
 * sign up: at the worst case above (~$0.48 a turn) 100 turns is ~$48, so one
 * day of abuse cannot take the studio down for the rest of the month. Real
 * turns cost $0.02-0.04, so a full day is $2-4. It is about 25 meditations a
 * day, against 25 renders a month (MAX_GLOBAL_AUDIO_GENERATIONS_PER_MONTH).
 *
 * The cost of a low cap is that four accounts at their own ceiling reach it
 * and pause the studio for everyone until turns age out. /api/chat reports
 * that to Sentry. Raise it together with the spend limit.
 */
export function getGlobalDailyChatTurnLimit(): number {
  return readPositiveInt("MAX_GLOBAL_DAILY_CHAT_TURNS", 100);
}

export type ChatTurnReservation =
  | { ok: true }
  | {
      ok: false;
      reason: "quota_exceeded";
      /** When the next turn frees up (ISO), or null when it could not be read. */
      resetsAt: string | null;
    }
  | { ok: false; reason: "global_cap_reached" };

/**
 * The `code` of /api/chat's 429 at the per-user ceiling. The studio tells
 * the ceiling from a real failure by the status and this code, never by the
 * sentence, which is free to change.
 */
export const DAILY_CHAT_LIMIT_CODE = "daily_chat_limit";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When the user's next turn frees up under the rolling 24-hour ceiling: the
 * `limit`-th newest turn leaves the window 24 hours after it was taken. Null
 * when the ledger cannot be read; the refusal stands either way.
 */
export async function chatCeilingResetsAt(
  supabase: SupabaseClient,
  userId: string,
  limit: number,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("chat_turns")
    .select("created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .range(limit - 1, limit - 1)
    .maybeSingle();
  const takenAt = Date.parse((data as { created_at?: string } | null)?.created_at ?? "");
  if (error || Number.isNaN(takenAt)) return null;
  return new Date(takenAt + DAY_MS).toISOString();
}

/**
 * Reserve one model turn in the chat_turns ledger, or say which ceiling
 * refused it. Every turn the model runs is one row, continuations included
 * (the route skips this only for a verified audio start), and the row is
 * keyed by user, so deleting messages or chats refunds nothing. `supabase`
 * must be the service-role client: only it may call reserve_chat_turn, which
 * takes advisory locks so concurrent requests cannot all pass one count.
 */
export async function reserveChatTurn(
  supabase: SupabaseClient,
  userId: string,
): Promise<ChatTurnReservation> {
  const perUserCap = getDailyChatMessageLimit();
  const { error } = await supabase.rpc("reserve_chat_turn", {
    p_user_id: userId,
    p_per_user_cap: perUserCap,
    p_global_cap: getGlobalDailyChatTurnLimit(),
  });
  if (!error) return { ok: true };

  const reason = error.message?.trim();
  if (reason === "quota_exceeded") {
    return {
      ok: false,
      reason,
      resetsAt: await chatCeilingResetsAt(supabase, userId, perUserCap).catch(() => null),
    };
  }
  if (reason === "global_cap_reached") return { ok: false, reason };
  throw new Error(`reserve_chat_turn failed: ${error.message}`);
}
