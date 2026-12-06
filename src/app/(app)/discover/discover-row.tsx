import Link from "next/link";
import { MeditationCover } from "@/components/meditation-cover";
import { RatingSummary } from "@/components/rating-summary";
import { hasRatings } from "@/lib/meditation/rating-display";
import { metaLine } from "@/lib/meditation/meta";
import type { MeditationWithMeta } from "@/lib/meditation/types";

/** The tag and the length; a shelf is not about when it was made. */
function meta(m: MeditationWithMeta) {
  return metaLine({ tags: m.tags, settings: m.settings });
}

/**
 * One shelf on /discover, Spotify style: a heading over a row of covers that
 * scrolls sideways inside the column, so the page itself never does. On a
 * phone the row runs to the screen edges; the first card still lines up with
 * the heading.
 *
 * No bookmark here (card ZEN-12): a listener opens the meditation and learns
 * about it before saving it, so the control lives on the meditation page only.
 */
export function DiscoverRow({
  id,
  title,
  description,
  meditations,
  bylines = {},
}: {
  id: string;
  title: string;
  description: string;
  meditations: MeditationWithMeta[];
  /** The author's name by meditation id, where there is one to show. */
  bylines?: Record<string, string>;
}) {
  if (meditations.length === 0) return null;

  return (
    <section aria-labelledby={id} className="space-y-4">
      <div className="space-y-1">
        <h2 id={id} className="font-serif text-xl font-medium">
          {title}
        </h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <ul className="-mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6">
        {meditations.map((m) => (
          <li key={m.id} className="w-36 shrink-0 snap-start sm:w-44">
            <Link
              href={`/meditation/${m.id}`}
              className="group block space-y-3 rounded-xl outline-none tap-highlight-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {/* Drawn at the desktop width and scaled down to the phone's. */}
              <MeditationCover
                id={m.id}
                tags={m.tags ?? []}
                title={m.title}
                size={176}
                coverUrl={m.cover_url}
                // Pressed, the art dims at once, a step past its hover; it fades back.
                className="h-auto w-full group-active:opacity-75 group-active:duration-0 motion-safe:transition-opacity motion-safe:duration-75"
              />
              <div className="space-y-1">
                <p className="line-clamp-2 font-serif text-base font-medium leading-snug group-hover:text-accent-foreground">
                  {m.title}
                </p>
                {(meta(m) || hasRatings(m.rating)) && (
                  <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                    <span className="min-w-0 truncate">
                      <RatingSummary stats={m.rating} className="align-[-1px]" />
                      {hasRatings(m.rating) && meta(m) && " · "}
                      {meta(m)}
                    </span>
                  </p>
                )}
                {/* The author on a line of their own: a shelf card is too
                    narrow to lead the meta line with a name, which would
                    truncate the tag and length away (ZEN-29). */}
                {bylines[m.id] && (
                  <p className="truncate text-xs text-muted-foreground">{bylines[m.id]}</p>
                )}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
