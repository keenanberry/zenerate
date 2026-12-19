"use client";

import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { AudioCard } from "./audio-card";
import { MeditationCover } from "@/components/meditation-cover";
import { CoverViewer } from "./cover-viewer";
import { SoundPreviewCard } from "./sound-preview-card";
import type { StudioPart } from "./drafts";
import { useStudio } from "./studio-context";

/** Hands the card the chat it belongs to, so `renderStudioPart` stays one argument. */
function AudioCardSlot({ part }: { part: Extract<StudioPart, { type: "tool-offerAudio" }> }) {
  const { chatId, meditationId, addToolOutput } = useStudio();
  return (
    <AudioCard part={part} chatId={chatId} meditationId={meditationId} addToolOutput={addToolOutput} />
  );
}

/** The size the newest cover is shown at in the chat: big enough to judge, small beside the messages. */
const CHAT_COVER_SIZE = 192;

/**
 * A quiet line while makeCover runs, so a phone, where the canvas is a
 * closed sheet, still shows something is happening. Once it ends, the cover
 * it made, large enough to judge and pressed to open full size, while it is
 * still the meditation's cover; an older one is gone from storage, so a
 * replaced cover shows nothing. A failure shows nothing either: the agent
 * says so in a sentence.
 */
function CoverProgress({ part }: { part: Extract<StudioPart, { type: "tool-makeCover" }> }) {
  const { status, cover, meditationId, details } = useStudio();
  const live = status === "submitted" || status === "streaming";
  if (part.state === "output-available") {
    const url = cover.url;
    if (!meditationId || !url || part.output.coverUrl !== url) return null;
    return (
      <CoverViewer meditationId={meditationId} url={url} className="block w-fit rounded-xl">
        <MeditationCover
          id={meditationId}
          tags={details?.tags ?? []}
          title={details?.title ?? ""}
          size={CHAT_COVER_SIZE}
          coverUrl={url}
        />
      </CoverViewer>
    );
  }
  if (!live || (part.state !== "input-streaming" && part.state !== "input-available")) return null;
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden />
      Making a cover
    </p>
  );
}

/**
 * The chat's cards: tool parts that render as something to act on rather
 * than as text or a draft chip. Tasks 31 and 34 add their cases here; a part
 * with no case renders nothing.
 */
export function renderStudioPart(part: StudioPart): ReactNode | null {
  switch (part.type) {
    case "tool-offerAudio":
      return <AudioCardSlot part={part} />;
    case "tool-previewSounds":
      return <SoundPreviewCard part={part} />;
    case "tool-makeCover":
      return <CoverProgress part={part} />;
    default:
      return null;
  }
}
