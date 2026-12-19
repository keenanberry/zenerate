import { NextResponse } from "next/server";
import { experimental_transcribe as transcribe, gateway } from "ai";
import * as Sentry from "@sentry/nextjs";
import { isQuotaExempt } from "@/lib/audio/quota";
import {
  DAILY_TRANSCRIPTION_LIMIT_CODE,
  MAX_AUDIO_BYTES,
  TRANSCRIPTION_MODEL,
  releaseTranscription,
  reserveTranscription,
} from "@/lib/speech/limits";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@/lib/supabase/service-role";

export const maxDuration = 60;

/**
 * Voice input for the studio (ZEN-45): a recorded clip in, its text out. The
 * clip goes through Vercel's AI Gateway to TRANSCRIPTION_MODEL and is not
 * stored. The text goes back to the field it was spoken into, where the
 * person reads it and sends it like anything typed.
 *
 * Signed in only, and capped per account and across accounts per day
 * (src/lib/speech/limits.ts); accounts in QUOTA_EXEMPT_USER_IDS skip the caps.
 */
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const form = await req.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json({ error: "audio is required" }, { status: 400 });
  }
  if (audio.size > MAX_AUDIO_BYTES) {
    return NextResponse.json({ error: "That recording is too long." }, { status: 413 });
  }
  if (audio.type && !audio.type.startsWith("audio/")) {
    return NextResponse.json({ error: "audio must be an audio file" }, { status: 415 });
  }

  const service = createServiceClient();
  let reservedId: string | null = null;
  if (!isQuotaExempt(user.id)) {
    const reservation = await reserveTranscription(service, user.id);
    if (!reservation.ok) {
      return reservation.reason === "quota_exceeded"
        ? NextResponse.json(
            {
              error: "You've reached today's limit for voice input.",
              code: DAILY_TRANSCRIPTION_LIMIT_CODE,
            },
            { status: 429 },
          )
        : NextResponse.json(
            { error: "Voice input is busy right now. Try again in a little while." },
            { status: 503 },
          );
    }
    reservedId = reservation.id;
  }

  try {
    const { text } = await transcribe({
      model: gateway.transcriptionModel(TRANSCRIPTION_MODEL),
      audio: new Uint8Array(await audio.arrayBuffer()),
      abortSignal: req.signal,
      maxRetries: 1,
    });
    return NextResponse.json({ text: text.trim() });
  } catch (error) {
    if (reservedId) await releaseTranscription(service, reservedId).catch(() => {});
    if (!req.signal.aborted) Sentry.captureException(error, { tags: { area: "transcribe" } });
    return NextResponse.json(
      { error: "That didn't go through. Try again in a moment." },
      { status: 502 },
    );
  }
}
