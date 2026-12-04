import type { SupabaseClient } from "@supabase/supabase-js";
import type { StudioUIMessage } from "./tools";

/**
 * The audio card's "started" continuation is not one of the person's chat
 * turns: they clicked the card, and the agent's one line ("your audio is on
 * its way") follows from that click. So /api/chat runs it without reserving
 * a turn, as long as the server can tie it to a render it reserved itself.
 * A render is capped per month (src/lib/audio/quota.ts), and a card is
 * answered once, so a crafted request gets no turns it couldn't otherwise
 * have: anything that fails these checks is counted like any other turn.
 */

/** A started card, as jsonb containment (`@>`) matches it inside `parts`. */
const STARTED = { type: "tool-offerAudio", state: "output-available", output: { outcome: "started" } };

function startedCards(message: StudioUIMessage): Set<string> {
  const ids = new Set<string>();
  for (const part of message.parts) {
    if (part.type === "tool-offerAudio" && part.state === "output-available" && part.output.outcome === "started") {
      ids.add(part.toolCallId);
    }
  }
  return ids;
}

/**
 * True when `answered` (the stored message with the card's answer filled in)
 * starts audio from a card that `stored` held open, and `stored` had started
 * none before: one free continuation per message, however many cards it has.
 */
export function answersWithStart(stored: StudioUIMessage, answered: StudioUIMessage): boolean {
  if (startedCards(stored).size > 0) return false;
  return startedCards(answered).size > 0;
}

/**
 * True when this user reserved a render of this meditation after `askedId`,
 * the message that led to the card, and it was not refunded (a refund means
 * the render never started). `supabase` must be the service-role client:
 * the audio ledger and the chat's messages are read past RLS, and every
 * filter here names the user, the chat or the meditation the caller owns.
 * Any read that fails answers false, so the turn is counted.
 */
export async function reservedRenderSince(
  supabase: SupabaseClient,
  { userId, chatId, meditationId, askedId }: { userId: string; chatId: string; meditationId: string; askedId: string },
): Promise<boolean> {
  const { data: asked, error: askedError } = await supabase
    .from("chat_messages")
    .select("created_at")
    .eq("id", askedId)
    .eq("chat_id", chatId)
    .maybeSingle();
  const askedAt = (asked as { created_at?: string } | null)?.created_at;
  if (askedError || !askedAt) return false;

  const { data: events, error } = await supabase
    .from("audio_generation_events")
    .select("id")
    .eq("user_id", userId)
    .eq("meditation_id", meditationId)
    .neq("status", "refunded")
    .gte("created_at", askedAt)
    .limit(1);
  return !error && Array.isArray(events) && events.length > 0;
}

/**
 * Claim the free continuation for `answered`: save its parts over the stored
 * message, but only while the stored message still has no started card.
 * Two "started" requests for the same message can both pass the checks above
 * before either saves; Postgres re-checks the filter on the locked row, so
 * only one update lands and only that request runs free. The others, like a
 * failed write, answer false and are counted. `supabase` must be the
 * service-role client (chat_messages is read-only to its owner).
 */
export async function claimStart(
  supabase: SupabaseClient,
  chatId: string,
  answered: StudioUIMessage,
): Promise<boolean> {
  const { data, error } = await supabase
    .from("chat_messages")
    .update({ parts: answered.parts })
    .eq("id", answered.id)
    .eq("chat_id", chatId)
    .not("parts", "cs", JSON.stringify([STARTED]))
    .select("id");
  return !error && Array.isArray(data) && data.length > 0;
}
