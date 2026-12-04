import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Upper bound on the text of a single chat message. A meditation request is a
 * sentence or two; this is an abuse guard, not a product limit.
 */
export const MAX_MESSAGE_CHARS = 4000;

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
 *   Worst case: maxOutputTokens 8000 per step, 5 steps per turn
 *   (src/app/api/chat/route.ts) at $10/MTok output -> ~$0.40 a turn, ~$12 a
 *   day. Input tokens grow with the conversation and are not in that figure.
 *
 * A paid plan would raise this per user (paid-tier.md). The Anthropic spend
 * limit stays the hard backstop.
 */
export function getDailyChatMessageLimit(): number {
  return readPositiveInt("PER_USER_DAILY_CHAT_MESSAGES", 30);
}

/**
 * Every account's turns together, per rolling 24 hours: the per-user ceiling
 * times the number of accounts is otherwise unbounded. At the worst case
 * above (~$0.40 a turn) the default is ~$800 a day; real turns cost a small
 * fraction of that. The Anthropic spend limit stays the hard backstop.
 */
export function getGlobalDailyChatTurnLimit(): number {
  return readPositiveInt("MAX_GLOBAL_DAILY_CHAT_TURNS", 2000);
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
 * (the route skips this only for a verified audio start), and the row is keyed by user, so deleting messages or chats refunds
 * nothing. `supabase` must be the service-role client: only it may call
 * reserve_chat_turn, which takes advisory locks so concurrent requests
 * cannot all pass one count.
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
