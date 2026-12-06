"use client";

import { useState } from "react";
import Link from "next/link";
import { FavoriteButton } from "@/components/favorite-button";
import { TrackPlayButton, useTrackAudio } from "@/components/track-play-button";
import { AudioStatusIcon } from "@/components/audio-status-icon";
import { MeditationCover } from "@/components/meditation-cover";
import { RatingSummary } from "@/components/rating-summary";
import { hasRatings } from "@/lib/meditation/rating-display";
import { metaLine } from "@/lib/meditation/meta";
import type { MeditationWithMeta } from "@/lib/meditation/types";
import { Globe } from "lucide-react";
import { cn } from "@/lib/utils";

/** What a row reads from a meditation; any MeditationWithMeta has it. */
export type TrackRowMeditation = Pick<
  MeditationWithMeta,
  "id" | "title" | "tags" | "settings" | "status" | "audio_url" | "is_public" | "is_favorited" | "rating" | "cover_url"
>;

interface TrackRowProps {
  meditation: TrackRowMeditation;
  index: number;
  showIndex: boolean;
  showFavorite: boolean;
  showVisibility: boolean;
  /** The author's name on someone else's meditation, on a line of its own. */
  byline?: string;
  actions?: React.ReactNode;
}

/**
 * One meditation in a list, as a music app draws a track (task 48): the
 * cover, the title (up to two lines), one quiet line under it led by the
 * average rating, and the author's name on a line of its own when there is
 * one, as Insight Timer lists its tracks. Nothing ends in "…" on a phone
 * unless a title runs past two lines. A Hairline rule between
 * rows starts where the text starts, so the covers keep a clean column.
 *
 * The whole row opens the meditation's page, where Play is (task 55). From
 * `sm` the index column plays in place; it and the row's buttons sit above
 * the row's link.
 */
export function TrackRow({
  meditation: m,
  index,
  showIndex,
  showFavorite,
  showVisibility,
  byline,
  actions,
}: TrackRowProps) {
  const [playing, setPlaying] = useState(false);
  const audio = useTrackAudio({
    audioUrl: m.audio_url,
    status: m.status,
    onPlayingChange: setPlaying,
  });
  // No date: it pushed the line past a phone's width, and a list is already
  // in its own order (newest first in My meditations).
  const meta = metaLine({ tags: m.tags, settings: m.settings });

  return (
    <div
      className={cn(
        "group relative -mx-2 flex items-center gap-4 rounded-md px-2 sm:mx-0 sm:hover:bg-muted/50 has-[>div>a:active]:bg-card-hover motion-safe:transition-colors motion-safe:duration-75",
        playing && "sm:bg-primary/5",
      )}
    >
      {showIndex && (
        <TrackPlayButton
          audio={audio}
          index={index}
          title={m.title}
          className="hidden sm:flex"
        />
      )}

      <MeditationCover id={m.id} tags={m.tags ?? []} title={m.title} size={56} coverUrl={m.cover_url} />

      <div className="flex min-h-[4.5rem] min-w-0 flex-1 items-center gap-2 self-stretch border-t group-first:border-t-0">
        <Link
          href={`/meditation/${m.id}`}
          // Stretched over the whole row, cover included.
          className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-md py-3 outline-none tap-highlight-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-[3px] focus-visible:after:ring-ring/50"
        >
          <span className="flex min-w-0 items-start gap-2">
            <span
              className={cn(
                "line-clamp-2 text-base leading-snug font-medium",
                playing && "text-primary",
              )}
            >
              {m.title}
            </span>
            {showVisibility && m.is_public && (
              <Globe
                aria-label="Public"
                className="mt-1.5 h-3 w-3 shrink-0 text-muted-foreground"
              />
            )}
          </span>
          {(meta || m.status !== "completed" || hasRatings(m.rating)) && (
            <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground tabular-nums">
              <AudioStatusIcon status={m.status} />
              <span className="truncate">
                <RatingSummary stats={m.rating} className="align-[-1px]" />
                {hasRatings(m.rating) && meta && " · "}
                {meta}
              </span>
            </span>
          )}
          {byline && <span className="truncate text-sm text-muted-foreground">{byline}</span>}
        </Link>

        {showFavorite && (
          <span className="relative z-10">
            <FavoriteButton
              meditationId={m.id}
              isFavorited={m.is_favorited ?? false}
              title={m.title}
            />
          </span>
        )}

        {actions && <span className="relative z-10">{actions}</span>}
      </div>
    </div>
  );
}
