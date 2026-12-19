import type { SupabaseClient } from "@supabase/supabase-js";
import { readPositiveInt } from "@/lib/ai/quota";

/**
 * Voice input in the studio (ZEN-45): the person records a clip and
 * /api/transcribe turns it into text through Vercel's AI Gateway. This file
 * holds the bounds on that, shared by the route and the recorder.
 */

/** The transcription model, as a Gateway id. */
export const TRANSCRIPTION_MODEL = "openai/gpt-4o-mini-transcribe";

/**
 * The largest upload /api/transcribe takes. MAX_RECORDING_SECONDS (two minutes,
 * in src/lib/speech/dictation.ts) is about 0.5 MB of
 * Opus (Chrome, Firefox) or 2 MB of AAC (Safari); Vercel refuses a function
 * body over 4.5 MB before the route sees it.
 */
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

/**
 * Per account, per rolling 24 hours. An abuse ceiling, not a product limit:
 * gpt-4o-mini-transcribe costs about $0.003 a minute, so the worst case is
 * 60 two-minute clips, about $0.36 an account a day.
 */
export function getDailyTranscriptionLimit(): number {
  return readPositiveInt("PER_USER_DAILY_TRANSCRIPTIONS", 60);
}

/** Every account together, per rolling 24 hours: worst case about $18 a day. */
export function getGlobalDailyTranscriptionLimit(): number {
  return readPositiveInt("MAX_GLOBAL_DAILY_TRANSCRIPTIONS", 3000);
}

/** The `code` of /api/transcribe's 429 at the per-user cap. The recorder reads this, never the sentence. */
export const DAILY_TRANSCRIPTION_LIMIT_CODE = "daily_transcription_limit";

export type TranscriptionReservation =
  | { ok: true; id: string | null }
  | { ok: false; reason: "quota_exceeded" | "global_cap_reached" };

/**
 * Reserve one transcription in the ledger, or say which cap refused it.
 * `supabase` must be the service-role client: only it may call the
 * functions, which lock so concurrent requests cannot all pass one count.
 */
export async function reserveTranscription(
  supabase: SupabaseClient,
  userId: string,
): Promise<TranscriptionReservation> {
  const { data, error } = await supabase.rpc("reserve_transcription", {
    p_user_id: userId,
    p_per_user_cap: getDailyTranscriptionLimit(),
    p_global_cap: getGlobalDailyTranscriptionLimit(),
  });
  if (!error) return { ok: true, id: typeof data === "string" ? data : null };
  const reason = error.message?.trim();
  if (reason === "quota_exceeded" || reason === "global_cap_reached") return { ok: false, reason };
  throw new Error(`reserve_transcription failed: ${error.message}`);
}

/** Give a reserved slot back after the model failed. Best effort. */
export async function releaseTranscription(supabase: SupabaseClient, id: string): Promise<void> {
  await supabase.rpc("release_transcription", { p_id: id });
}
