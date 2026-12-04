import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { start } from "workflow/api";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@/lib/supabase/service-role";
import { processAudioWorkflow } from "@/lib/audio/workflow";
import { reserveAudioGeneration, getQuotaConfig } from "@/lib/audio/quota";
import { startRunOrRevert } from "@/lib/audio/start-run";
import { DEFAULT_VOICE_ID, resolveVoiceId } from "@/lib/voices/catalog";
import { getVoices } from "@/lib/voices/server";
import { AMBIENCES, isAmbienceId } from "@/lib/meditation/ambience";
import { MONTHLY_RENDER_CAP_CODE } from "@/lib/audio/render-cap";
import { checkRenderScript, checkRenderSettings } from "@/lib/audio/render-bounds";

export const maxDuration = 30;

export async function POST(req: Request) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const meditationId: unknown = body?.meditationId;
  const voiceId: unknown = body?.voiceId;
  const ambience: unknown = body?.ambience ?? null;
  const retryOfEventId: unknown = body?.retryOfEventId ?? null;

  if (!meditationId || typeof meditationId !== "string") {
    return NextResponse.json(
      { error: "meditationId is required" },
      { status: 400 },
    );
  }
  // Optional, like the voice: a retry sends none and keeps the saved bed.
  if (ambience !== null && !isAmbienceId(ambience)) {
    return NextResponse.json({ error: "Unknown ambience" }, { status: 400 });
  }
  if (retryOfEventId !== null && typeof retryOfEventId !== "string") {
    return NextResponse.json(
      { error: "retryOfEventId must be a string when provided" },
      { status: 400 },
    );
  }

  const { data: meditation, error } = await supabase
    .from("meditations")
    .select("id, user_id, status, script, settings")
    .eq("id", meditationId)
    .single();

  if (error || !meditation) {
    return NextResponse.json({ error: "Meditation not found" }, { status: 404 });
  }
  if (meditation.user_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: draft, error: draftError } = await supabase
    .from("meditation_drafts")
    .select("script, render_status")
    .eq("meditation_id", meditationId)
    .maybeSingle();
  if (draftError) {
    return NextResponse.json({ error: "Failed to read the draft" }, { status: 500 });
  }

  // A retry follows a failed render. Otherwise there must be a script with no
  // audio yet, a failed render to try again at full price (its free retry
  // spent or refused), or a revision (a meditation_drafts row) made after the
  // audio, which the workflow renders in place of the current script.
  //
  // A revision of a meditation that has audio is a draft render: status stays
  // completed for its whole life, so the current version keeps playing for
  // everyone, and the draft's render_status carries the render's own state
  // instead. It lives in the owner-only drafts table, never on the meditation.
  const draftStatus = (draft?.render_status ?? null) as "processing" | "failed" | null;
  const draftRender = meditation.status === "completed" && draft !== null;
  const allowed = retryOfEventId
    ? meditation.status === "failed" || (draftRender && draftStatus === "failed")
    : meditation.status === "script_ready" ||
      meditation.status === "failed" ||
      (draftRender && draftStatus !== "processing");
  if (!allowed) {
    return NextResponse.json(
      {
        error:
          draftRender && draftStatus === "processing"
            ? "Audio is already being made for this meditation."
            : `Cannot generate audio: meditation status is "${meditation.status}"${retryOfEventId ? ", and only a failed render can be retried" : ""}`,
      },
      { status: 409 },
    );
  }

  // Everything below is checked before reserving quota, so a rejected request
  // never costs the user a generation.
  //
  // What the render will cost. The script and settings are the owner's to
  // write, so they are bounded here and not trusted from the studio; the
  // workflow checks them again on what it hands the sandbox. The script is
  // the one the workflow renders: the draft when there is one.
  const script = (draft as { script?: string } | null)?.script ?? meditation.script ?? "";
  const scriptCheck = checkRenderScript(script);
  if (!scriptCheck.ok) {
    return NextResponse.json({ error: scriptCheck.error }, { status: 400 });
  }
  const settings = checkRenderSettings(meditation.settings);
  if (!settings.ok) {
    return NextResponse.json(
      { error: "This meditation's audio settings are not valid. Pick a voice and background again." },
      { status: 400 },
    );
  }

  // The voice must be in the collection, or any ElevenLabs library voice
  // could narrate. A requested one is checked; with none (a retry), the saved
  // one, else the default, is checked the same way and handed to the
  // workflow, which never reads the voice off the row itself.
  let allowedVoices: Set<string>;
  try {
    allowedVoices = new Set((await getVoices()).map((v) => v.voiceId));
  } catch (err) {
    console.error("Could not load voices:", err);
    return NextResponse.json(
      { error: "Voices are temporarily unavailable. Try again shortly." },
      { status: 503 },
    );
  }
  const voice = resolveVoiceId(voiceId, allowedVoices);
  const renderVoice = voice.ok
    ? resolveVoiceId(voice.voiceId ?? settings.settings.voice ?? DEFAULT_VOICE_ID, allowedVoices)
    : voice;
  if (!voice.ok || !renderVoice.ok || !renderVoice.voiceId) {
    return NextResponse.json({ error: "Unknown voice" }, { status: 400 });
  }

  const serviceClient = createServiceClient();
  const reserve = await reserveAudioGeneration(
    { userId: user.id, meditationId, retryOfEventId },
    serviceClient,
    getQuotaConfig(),
  );

  if (!reserve.ok) {
    if (reserve.reason === "quota_exceeded") {
      // An expected outcome: the panel and the card read the code and show
      // the cap as a notice. Not logged.
      return NextResponse.json(
        {
          error: "You've used this month's audio renders.",
          code: MONTHLY_RENDER_CAP_CODE,
          remaining: 0,
        },
        { status: 429 },
      );
    }
    if (reserve.reason === "global_cap_reached") {
      return NextResponse.json(
        { error: "Audio generation is temporarily unavailable. Try again next month." },
        { status: 503 },
      );
    }
    if (reserve.reason === "free_retry_used") {
      // One free retry per original failure: this render was the free retry.
      return NextResponse.json(
        {
          error:
            "The free retry for this meditation has been used. Trying again counts against your monthly renders.",
          code: "free_retry_used",
        },
        { status: 400 },
      );
    }
    return NextResponse.json(
      { error: "This generation can't be retried for free." },
      { status: 400 },
    );
  }

  // Compare-and-set on the state read above: of two requests that both
  // passed the check (a double click), only one flips the row, and the other
  // gives its reservation back. A draft render flips the draft, and the voice
  // and ambience are saved when the draft is promoted, not now: until then
  // settings describe the current version. status is service-role only (task
  // 58), so the meditation's flip runs on the service role, scoped to the
  // owner the RLS read above already matched.
  const now = new Date().toISOString();
  let flip;
  if (draftRender) {
    flip = supabase
      .from("meditation_drafts")
      .update({ render_status: "processing", updated_at: now })
      .eq("meditation_id", meditationId);
    flip = draftStatus === null ? flip.is("render_status", null) : flip.eq("render_status", draftStatus);
  } else {
    flip = serviceClient
      .from("meditations")
      .update({
        updated_at: now,
        status: "processing_audio",
        // Saved so a free retry, which sends neither, narrates in the same
        // voice over the same bed.
        ...((voice.voiceId || ambience) && {
          settings: {
            ...(meditation.settings ?? {}),
            ...(voice.voiceId && { voice: voice.voiceId }),
            ...(ambience && { music: ambience, volume: AMBIENCES[ambience].volume }),
          },
        }),
      })
      .eq("id", meditationId)
      .eq("user_id", user.id)
      .eq("status", meditation.status);
  }
  const { data: flipped, error: updateError } = await flip.select(
    draftRender ? "meditation_id" : "id",
  );

  if (updateError || !flipped || flipped.length === 0) {
    // Refund the reserved slot so the user isn't charged for our failure.
    // 'refunded', not 'failed': a failed render counts toward the caps.
    await serviceClient
      .from("audio_generation_events")
      .update({ status: "refunded", completed_at: new Date().toISOString() })
      .eq("id", reserve.eventId);
    if (!updateError) {
      return NextResponse.json(
        { error: "Audio is already being made for this meditation." },
        { status: 409 },
      );
    }
    return NextResponse.json(
      { error: "Failed to update meditation status" },
      { status: 500 },
    );
  }

  const run = await startRunOrRevert({
    start: () => start(processAudioWorkflow, [meditationId, renderVoice.voiceId, reserve.eventId, ambience]),
    // No run exists, so the workflow's own failure path will never fire:
    // put the script back where it was and refund the reserved generation.
    revert: async () => {
      await Promise.all([
        draftRender
          ? serviceClient
              .from("meditation_drafts")
              .update({ render_status: draftStatus, updated_at: new Date().toISOString() })
              .eq("meditation_id", meditationId)
          : serviceClient
              .from("meditations")
              .update({ status: meditation.status, updated_at: new Date().toISOString() })
              .eq("id", meditationId),
        serviceClient
          .from("audio_generation_events")
          .update({ status: "refunded", completed_at: new Date().toISOString() })
          .eq("id", reserve.eventId),
      ]);
    },
  });

  if (!run.ok) {
    console.error(`Could not start the audio workflow for ${meditationId}:`, run.error);
    Sentry.captureException(run.error, { tags: { area: "audio", meditationId } });
    return NextResponse.json(
      {
        error:
          "Audio generation couldn't start. Nothing was used from your monthly allowance; try again in a minute.",
      },
      { status: 503 },
    );
  }

  return NextResponse.json(
    {
      meditationId,
      runId: run.runId,
      eventId: reserve.eventId,
      status: draftRender ? "completed" : "processing_audio",
      draftStatus: draftRender ? "processing" : null,
    },
    { status: 202 },
  );
}
