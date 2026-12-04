"use client";

import { useCallback, useState } from "react";
import type { MeditationWithMeta, MeditationStatus } from "@/lib/meditation/types";
import { GenerateAudioPanel, type QuotaProp } from "@/components/generate-audio-panel";
import { AudioProcessingStatus } from "@/components/audio-processing-status";
import { SessionPlayer } from "@/components/session-player";
import { getMeditationAudio } from "@/lib/meditation/actions";
import { generateErrorMessage } from "@/lib/audio/generate-error";
import { isRenderCapResponse } from "@/lib/audio/render-cap";
import { FailedRenderCard } from "@/components/failed-render-card";
import { failedRenderOffer, type FailedRenderOffer } from "@/lib/audio/failed-render";
import { getRetryOffer, type RetryOffer } from "@/lib/audio/actions";

interface AudioSectionProps {
  meditation: MeditationWithMeta;
  isOwner: boolean;
  isSignedIn: boolean;
  quota: QuotaProp;
  freeRetryEventId: string | null;
  /** "Sleep · 20 min", under the title in the session view. */
  meta: string;
}

export function AudioSection({
  meditation,
  isOwner,
  isSignedIn,
  quota,
  freeRetryEventId,
  meta,
}: AudioSectionProps) {
  const [status, setStatus] = useState<MeditationStatus>(meditation.status);
  const [audio, setAudio] = useState({
    url: meditation.audio_url,
    waveform: meditation.waveform ?? null,
  });
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  // The server's answer to "what can a failed render do next", from the page
  // load and asked again whenever a render fails here. Null while it is being
  // asked, so a spent free retry is never offered on a stale answer.
  const [retryOffer, setRetryOffer] = useState<RetryOffer | null>({
    freeRetryEventId,
    quota: { ...quota, unlimited: quota.unlimited ?? false },
  });

  const reloadRetryOffer = useCallback(async () => {
    setRetryOffer(null);
    try {
      setRetryOffer(await getRetryOffer(meditation.id));
    } catch {
      setRetryError("Couldn't check what's available. Reload the page to try again.");
    }
  }, [meditation.id]);

  const handleGenerationStarted = useCallback(() => {
    setStatus("processing_audio");
  }, []);

  const handleCompleted = useCallback(async () => {
    const result = await getMeditationAudio(meditation.id);
    setAudio({ url: result.audio_url, waveform: result.waveform });
    setStatus("completed");
  }, [meditation.id]);

  const handleFailed = useCallback(() => {
    setStatus("failed");
    setRetryError(null);
    reloadRetryOffer();
  }, [reloadRetryOffer]);

  async function handleRetry(next: Extract<FailedRenderOffer, { action: "free" | "paid" }>) {
    if (retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const res = await fetch("/api/audio/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // A paid try again sends no voice or bed either: the route narrates
        // with the saved ones, as the failed render did.
        body: JSON.stringify({
          meditationId: meditation.id,
          ...(next.action === "free" && { retryOfEventId: next.eventId }),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        // The cap reached since the page loaded: not a failure. The fresh
        // answer has no renders left, and the card shows the cap notice.
        if (isRenderCapResponse(res.status, data)) {
          reloadRetryOffer();
          return;
        }
        throw new Error(generateErrorMessage(res.status, data));
      }
      setStatus("processing_audio");
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : "Something went wrong");
      // The answer has changed under us (a spent retry, the cap): ask again.
      reloadRetryOffer();
    } finally {
      setRetrying(false);
    }
  }

  if (status === "completed" && audio.url) {
    return (
      <SessionPlayer
        audioUrl={audio.url}
        waveform={audio.waveform}
        meditationId={meditation.id}
        title={meditation.title}
        tags={meditation.tags ?? []}
        coverUrl={meditation.cover_url}
        meta={meta}
        isSignedIn={isSignedIn}
        hasScript={!!meditation.script}
      />
    );
  }

  if (status === "processing_audio") {
    return (
      <AudioProcessingStatus
        meditationId={meditation.id}
        onCompleted={handleCompleted}
        onFailed={handleFailed}
      />
    );
  }

  if (status === "failed" && isOwner) {
    return (
      <FailedRenderCard
        offer={retryOffer && failedRenderOffer(retryOffer.freeRetryEventId, retryOffer.quota)}
        starting={retrying}
        error={retryError}
        onRetry={handleRetry}
      />
    );
  }

  if (status === "script_ready" && isOwner) {
    return (
      <GenerateAudioPanel
        meditationId={meditation.id}
        settings={meditation.settings}
        quota={quota}
        onStarted={handleGenerationStarted}
      />
    );
  }

  return null;
}
