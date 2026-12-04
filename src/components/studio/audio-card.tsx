"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { UseChatHelpers } from "@ai-sdk/react";
import { AlertCircle, ArrowUpRight, AudioLines, Loader2, RotateCcw } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AmbienceChoice, VoiceChoice } from "@/components/audio-choices";
import { AudioProcessingStatus } from "@/components/audio-processing-status";
import { AudioPlayer } from "@/components/audio-player";
import { getAudioOffer, type AudioOffer } from "@/lib/audio/actions";
import { generateErrorMessage } from "@/lib/audio/generate-error";
import { isRenderCapResponse, rendersLeftLine } from "@/lib/audio/render-cap";
import { RenderCapNotice } from "@/components/render-cap-notice";
import { useStudio } from "@/components/studio/studio-context";
import { choiceNote, resolveChoice } from "@/lib/audio/choices";
import { getMeditationAudio } from "@/lib/meditation/actions";
import { DEFAULT_VOICE_ID } from "@/lib/voices/catalog";
import { ReplaceOrKeep } from "@/components/studio/replace-or-keep";
import type { AmbienceId } from "@/lib/meditation/ambience";
import type { Waveform } from "@/lib/meditation/types";
import type { StudioUIMessage } from "@/lib/chat/tools";

type OfferAudioPart = Extract<StudioUIMessage["parts"][number], { type: "tool-offerAudio" }>;

interface AudioCardProps {
  /**
   * The agent's offerAudio call this card answers. Absent when the studio
   * shows the card on its own, as the way to make audio once the daily chat
   * ceiling is reached: then a render answers nothing and there is no
   * "Not now".
   */
  part?: OfferAudioPart;
  chatId: string;
  /** Null until the first writeScript has created the meditation. */
  meditationId: string | null;
  addToolOutput: UseChatHelpers<StudioUIMessage>["addToolOutput"];
}

function formatLength(seconds: number) {
  return `about ${Math.max(1, Math.round(seconds / 60))} min`;
}

/**
 * The `offerAudio` tool part: pick a voice, make the audio, watch it render,
 * then play it here. The agent only shows this card. A render starts on the
 * owner's click and nowhere else, and only then is the tool answered.
 */
export function AudioCard({ part, meditationId, addToolOutput }: AudioCardProps) {
  const { reportRenderStatus } = useStudio();
  const [offer, setOffer] = useState<AudioOffer | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [waveform, setWaveform] = useState<Waveform | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [voiceId, setVoiceId] = useState<string | null>(null);
  const [ambience, setAmbience] = useState<AmbienceId | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Set when this card watched a draft render finish. Only then does it ask
  // whether to keep the version that render replaced; on a later visit the
  // owner deletes versions from the meditation page instead.
  const [askKeep, setAskKeep] = useState(false);
  // State updates are async, so a second click in the same frame would still
  // see `starting` false. The ref closes that gap.
  const startingRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!meditationId) return;
    try {
      const [next, audio] = await Promise.all([
        getAudioOffer(meditationId),
        getMeditationAudio(meditationId),
      ]);
      setOffer(next);
      setAudioUrl(audio.audio_url);
      setWaveform(audio.waveform);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [meditationId]);

  useEffect(() => {
    // The card's state lives in the meditation, not the message.
    refresh();
  }, [refresh]);

  // The chat hides the agent's "on its way" once this shows a failed render.
  const renderStatus = offer?.status ?? null;
  useEffect(() => {
    if (renderStatus) reportRenderStatus(renderStatus);
  }, [renderStatus, reportRenderStatus]);

  const awaitingAnswer = !part || part.state === "input-available";
  const dismissed = part?.state === "output-available" && part.output.outcome === "dismissed";

  async function start(body: Record<string, unknown>, answer: boolean) {
    if (!meditationId || startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setError(null);

    try {
      const res = await fetch("/api/audio/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meditationId, ...body }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        // The cap reached since the card loaded: not a failure. The refreshed
        // offer has no renders left, and the card shows the notice.
        if (isRenderCapResponse(res.status, data)) {
          refresh();
          return;
        }
        throw new Error(generateErrorMessage(res.status, data));
      }
      setOffer(
        (current) =>
          current && {
            ...current,
            status: "processing_audio",
            draftRender:
              current.draftRender || (current.status === "completed" && current.rendersDraft),
          },
      );
      if (answer && part) {
        addToolOutput({
          tool: "offerAudio",
          toolCallId: part.toolCallId,
          output: {
            outcome: "started",
            voice: (body.voiceId as string) ?? undefined,
            ambience: (body.ambience as AmbienceId) ?? undefined,
          },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      // A 409 means the meditation moved on (another tab started it); show
      // where it is now rather than a button that will keep failing.
      refresh();
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  }

  function dismiss() {
    if (!part) return;
    addToolOutput({
      tool: "offerAudio",
      toolCallId: part.toolCallId,
      output: { outcome: "dismissed" },
    });
  }

  const handleCompleted = useCallback(() => {
    refresh();
  }, [refresh]);

  const handleDraftCompleted = useCallback(() => {
    setAskKeep(true);
    refresh();
  }, [refresh]);

  // A free retry sends the voice and bed the owner picked, so a retried
  // revision is made with them rather than the current version's saved ones.
  const started =
    part?.state === "output-available" && part.output.outcome === "started" ? part.output : undefined;
  const startedVoice = started?.voice;
  const startedAmbience = started?.ambience;
  // The agent's preselection, when it made one.
  const suggestedAmbience = part?.input?.ambience ?? undefined;

  if (dismissed) {
    return (
      <p className="text-sm text-muted-foreground">
        Audio skipped for now. Ask for it whenever you&apos;re ready.
      </p>
    );
  }

  if (!meditationId || loadError) {
    return (
      <Card>
        <CardContent className="space-y-2">
          <h2 className="font-serif text-lg font-medium">Make the audio</h2>
          <p className="text-sm text-muted-foreground">
            {loadError
              ? "This meditation couldn't be loaded. Reload the page to try again."
              : "Audio becomes available once there's a script."}
          </p>
        </CardContent>
      </Card>
    );
  }

  if (!offer) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading audio options...
        </CardContent>
      </Card>
    );
  }

  if (offer.status === "processing_audio") {
    return (
      <AudioProcessingStatus
        meditationId={meditationId}
        draft={offer.draftRender}
        onCompleted={offer.draftRender ? handleDraftCompleted : handleCompleted}
        onFailed={handleCompleted}
      />
    );
  }

  if (offer.status === "failed") {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-5 py-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-destructive/10">
            <AlertCircle className="h-6 w-6 text-destructive" />
          </div>
          <div className="text-center">
            <p className="font-medium">Audio generation failed</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {offer.freeRetryEventId
                ? "Something went wrong during processing. You can retry once for free."
                : "Something went wrong during processing, and a free retry isn't available."}
            </p>
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {offer.freeRetryEventId && (
            <Button
              variant="outline"
              className="gap-2"
              disabled={starting}
              onClick={() =>
                start(
                  {
                    retryOfEventId: offer.freeRetryEventId,
                    ...(startedVoice && { voiceId: startedVoice }),
                    ...(startedAmbience && { ambience: startedAmbience }),
                  },
                  false,
                )
              }
            >
              <RotateCcw className="h-4 w-4" />
              {starting ? "Retrying..." : "Retry — free"}
            </Button>
          )}
        </CardContent>
      </Card>
    );
  }

  // The offer itself, only while the tool is still waiting for an answer. An
  // answered card shows the audio it led to instead.
  if (awaitingAnswer && offer.canRender) {
    const exhausted = !offer.quota.unlimited && offer.quota.remaining === 0;
    const voice = resolveChoice({
      picked: voiceId,
      saved: offer.voice,
      lastUsed: offer.lastUsed.voice,
      fallback: DEFAULT_VOICE_ID,
    });
    // The agent only suggests a bed on a re-render when the person asked for
    // a different background, and its suggestion beats last time's.
    const bed = resolveChoice<AmbienceId>({
      picked: ambience,
      suggested: suggestedAmbience,
      saved: offer.ambience,
      lastUsed: offer.lastUsed.ambience,
      fallback: "none",
    });

    return (
      // The chat scrolls this card's top into view when it appears, not its
      // bottom, so the voice is the first thing seen (task 56).
      <Card data-follow-anchor>
        <CardContent className="space-y-4">
          <div className="space-y-1">
            <h2 className="font-serif text-lg font-medium">Make the audio</h2>
            {offer.rendersDraft && (
              <p className="text-sm text-muted-foreground">
                Narrates your latest revision. The current audio keeps playing until the new one
                is ready.
              </p>
            )}
          </div>

          <div className="divide-y border-y">
            <VoiceChoice
              selectedVoiceId={voice.value}
              note={choiceNote(voice.origin)}
              onSelect={setVoiceId}
            />
            <AmbienceChoice
              selected={bed.value}
              note={choiceNote(bed.origin)}
              onSelect={setAmbience}
            />
          </div>

          {exhausted ? (
            <RenderCapNotice limit={offer.quota.limit} resetsAt={offer.quota.resetsAt} />
          ) : (
            <p className="text-xs tabular-nums text-muted-foreground">
              Runs {formatLength(offer.estimatedSeconds)} · {rendersLeftLine(offer.quota)}
            </p>
          )}

          {error && (
            <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-3">
              <p className="text-sm text-destructive">{error}</p>
            </div>
          )}

          <div className="flex justify-end gap-2">
            {part && (
              <Button variant="ghost" onClick={dismiss} disabled={starting}>
                Not now
              </Button>
            )}
            {/* While the render starts, the button stays at full strength with a
                spinner. `disabled` would fade it to half opacity for the few
                seconds the request takes, which read as a stuck overlay on a
                phone (task 50); `startingRef` already stops a second click. */}
            <Button
              onClick={() => start({ voiceId: voice.value, ambience: bed.value }, true)}
              disabled={exhausted}
              aria-disabled={starting || undefined}
              aria-busy={starting || undefined}
              className={cn("gap-2 sm:min-w-40", starting && "pointer-events-none")}
            >
              {starting ? (
                <>
                  <Loader2 className="h-4 w-4 motion-safe:animate-spin" />
                  Starting…
                </>
              ) : (
                <>
                  <AudioLines className="h-4 w-4" />
                  Make audio
                </>
              )}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (audioUrl) {
    return (
      <div className="space-y-2">
        <AudioPlayer
          audioUrl={audioUrl}
          waveform={waveform}
          title={offer.title}
          meditationId={meditationId}
          canDownload
        />
        <Link
          href={`/meditation/${meditationId}`}
          className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
        >
          Open the meditation page
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
        {askKeep && offer.latestVersionId && (
          <ReplaceOrKeep versionId={offer.latestVersionId} />
        )}
      </div>
    );
  }

  return (
    <p className="text-sm text-muted-foreground">
      There&apos;s no audio for this meditation yet.
    </p>
  );
}
