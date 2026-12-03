import type { ReactNode } from "react";
import { ParentLink } from "@/components/parent-link";
import {
  CoverGridSkeleton,
  LoadingStatus,
  Skeleton,
  TrackRowsSkeleton,
} from "@/components/skeleton";

/**
 * One of the Library's places (/library/favorites, /bookmarks, /meditations,
 * /collections): the eyebrow back to the Library, the title in Lora with an
 * optional toolbar at its right (the list/grid toggle), and the content 32px
 * below. `backLabel` names the page for a meditation opened from it, so that
 * meditation's eyebrow links back here (src/components/back-origin.tsx).
 */
export function LibrarySubpage({
  title,
  backLabel,
  toolbar,
  children,
}: {
  title: string;
  backLabel: string;
  toolbar?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-back-label={backLabel}>
      <div className="space-y-3">
        <ParentLink href="/library">Library</ParentLink>
        <div className="flex items-center justify-between gap-4">
          <h1 className="min-w-0 font-serif text-2xl font-medium tracking-tight">{title}</h1>
          {toolbar && <div className="shrink-0">{toolbar}</div>}
        </div>
      </div>
      <div className="mt-8">{children}</div>
    </div>
  );
}

/** A place with nothing in it yet: one sentence, and a way to fill it. */
export function LibraryEmptyState({
  message,
  children,
}: {
  message: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-xl border px-6 py-16 text-center">
      <p className="max-w-[48ch] text-muted-foreground">{message}</p>
      {children}
    </div>
  );
}

/**
 * A place the moment it is tapped: the eyebrow and the title are its own; the
 * view toggle and the content pulse, drawn in the place's default view (a
 * list, or Collections' grid). A listener who chose the other view sees it
 * swap in when the content arrives.
 */
export function LibrarySubpageLoading({
  title,
  view,
}: {
  title: string;
  view: "list" | "grid";
}) {
  return (
    // At least a screen tall, so the footer waits below the fold as it will.
    <div className="min-h-dvh">
      <LoadingStatus />
      <div className="space-y-3">
        <ParentLink href="/library">Library</ParentLink>
        <div className="flex items-center justify-between gap-4">
          <h1 className="min-w-0 font-serif text-2xl font-medium tracking-tight">{title}</h1>
          {/* ViewToggle's size: two 32px buttons in a bordered group. */}
          <Skeleton className="h-[34px] w-[66px] shrink-0" />
        </div>
      </div>
      <div className="mt-8">
        {view === "list" ? <TrackRowsSkeleton /> : <CoverGridSkeleton />}
      </div>
    </div>
  );
}
