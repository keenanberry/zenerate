import Link from "next/link";
import { AudioStatusIcon } from "@/components/audio-status-icon";
import { FavoriteButton } from "@/components/favorite-button";
import { InlinePlayButton } from "@/components/inline-play-button";
import { MeditationCover } from "@/components/meditation-cover";
import { RatingSummary } from "@/components/rating-summary";
import { hasRatings } from "@/lib/meditation/rating-display";
import { metaLine } from "@/lib/meditation/meta";
import type { MeditationWithMeta } from "@/lib/meditation/types";
import { Globe } from "lucide-react";

/** What a tile reads from a meditation; any MeditationWithMeta has it. */
export type CardMeditation = Pick<
  MeditationWithMeta,
  "id" | "title" | "tags" | "settings" | "status" | "audio_url" | "is_public" | "is_favorited" | "rating" | "cover_url"
>;

interface MeditationCardProps {
  meditation: CardMeditation;
  showFavorite?: boolean;
  showVisibility?: boolean;
  /** The author's name on someone else's meditation, on a line of its own. */
  byline?: string;
  /** Beside the heart, e.g. a bookmark's remove control, as a track row's actions. */
  actions?: React.ReactNode;
}

/**
 * The grid view's tile: an album, not a dashboard card. The cover at the
 * column's width, then the title and one quiet line, as the collection tiles
 * (task 54) and the landing page's row. On a phone the tile opens the page,
 * where Play is (task 55); from `sm` it can also play in place.
 */
export function MeditationCard({
  meditation,
  showFavorite = true,
  showVisibility = false,
  byline,
  actions,
}: MeditationCardProps) {
  const href = `/meditation/${meditation.id}`;
  const meta = metaLine({ tags: meditation.tags, settings: meditation.settings });

  return (
    <div className="group relative space-y-3">
      <Link
        href={href}
        tabIndex={-1}
        aria-hidden
        className="block tap-highlight-none group-has-[a:active]:opacity-75 group-has-[a:active]:duration-0 hover:opacity-90 motion-safe:transition-opacity motion-safe:duration-75"
      >
        {/* Drawn at the column's widest and scaled to fit it: about 314px, in
            the three-column grid just below lg (sm:grid-cols-3 in max-w-5xl),
            so a photo there loads the full image rather than the 512px one. */}
        <MeditationCover
          id={meditation.id}
          tags={meditation.tags ?? []}
          title={meditation.title}
          size={320}
          coverUrl={meditation.cover_url}
          className="h-auto w-full"
        />
      </Link>
      <div className="flex items-start gap-2">
        <Link
          href={href}
          className="min-w-0 flex-1 space-y-1 rounded-md outline-none tap-highlight-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <p className="line-clamp-2 font-serif text-base leading-snug font-medium group-hover:text-accent-foreground">
            {meditation.title}
          </p>
          {/* One quiet line, no pills (task 48), led by the average. In a
              phone's two columns it wraps word by word rather than ending in
              "…", and each "·" stays with the item before it, so no line opens
              with one. No date. The author takes a line of their own. */}
          <span className="block text-sm text-muted-foreground tabular-nums">
            <AudioStatusIcon status={meditation.status} className="mr-1.5 align-[-2px]" />
            {showVisibility && meditation.is_public && (
              <Globe aria-label="Public" className="mr-1.5 inline h-3 w-3 align-[-1px]" />
            )}
            {hasRatings(meditation.rating) && (
              <>
                <RatingSummary stats={meditation.rating} className="align-[-1px]" />
                {meta && "\u00a0· "}
              </>
            )}
            {meta.replaceAll(" · ", "\u00a0· ").replace(/(\d+) min/, "$1\u00a0min")}
          </span>
          {byline && <span className="block truncate text-xs text-muted-foreground">{byline}</span>}
        </Link>
        <div className="flex shrink-0 items-center">
          <InlinePlayButton
            audioUrl={meditation.audio_url}
            status={meditation.status}
            title={meditation.title}
            size="sm"
            className="hidden sm:inline-flex"
          />
          {showFavorite && (
            <FavoriteButton
              meditationId={meditation.id}
              isFavorited={meditation.is_favorited ?? false}
              title={meditation.title}
            />
          )}
          {actions}
        </div>
      </div>
    </div>
  );
}
