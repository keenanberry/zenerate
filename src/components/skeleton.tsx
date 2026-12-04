import { cn } from "@/lib/utils";

/**
 * The loading pulse (DESIGN.md: Hush, the muted fill, at half strength). One
 * block stands in for one thing that waits on data, rounded as that thing is
 * and at its size, so nothing moves when it arrives. It pulses only under
 * `motion-safe:`; with reduced motion it is a still fill. Hidden from screen
 * readers: the page's `LoadingStatus` says it once.
 */
export function Skeleton({
  className,
  onCard = false,
  ...props
}: React.ComponentProps<"div"> & {
  /**
   * On a card (`bg-card`). In dark, Hush is all but the card's own lightness,
   * so there the pulse steps up to Well, the field fill (`--input`).
   */
  onCard?: boolean;
}) {
  return (
    <div
      aria-hidden
      data-slot="skeleton"
      className={cn(
        "rounded-md motion-safe:animate-pulse",
        onCard ? "bg-muted/50 dark:bg-input" : "bg-muted/50",
        className,
      )}
      {...props}
    />
  );
}

/**
 * One line of text on its way: a bar of the text's cap height, centred in a
 * box of its line height (`line`, e.g. `h-6` for `text-base`), so the line
 * takes exactly the room the text will. Margins would do the same until a
 * `space-y-*` parent overrode them.
 */
export function SkeletonText({
  line,
  className,
  onCard = false,
}: {
  /** The line box: `h-4` for `text-xs`, `h-5` for `text-sm`, `h-6` for `text-base`, `h-8` for `text-2xl`. */
  line: string;
  /** The bar: its height and width. */
  className: string;
  onCard?: boolean;
}) {
  return (
    <div aria-hidden className={cn("flex items-center", line)}>
      <Skeleton onCard={onCard} className={className} />
    </div>
  );
}

/**
 * What a screen reader hears in a loading state, in place of the pulses.
 * Absolutely positioned (`sr-only`), so as the first child of a `space-y-*`
 * stack it moves nothing.
 */
export function LoadingStatus({ children = "Loading" }: { children?: React.ReactNode }) {
  return (
    <p role="status" className="sr-only">
      {children}
    </p>
  );
}

/**
 * The avatar to Account in a tab's header, as AccountAvatarLink sizes it.
 * Only where the real one will be: signed in (the shell has the bottom bar)
 * and below `md`, so a signed-out Discover header does not shrink on arrival.
 */
export function AvatarSkeleton() {
  return (
    <Skeleton className="hidden size-10 shrink-0 rounded-full group-has-[[data-bottom-bar]]/shell:max-md:block" />
  );
}

/**
 * A track list on its way (TrackRow, CollectionRow): the 56px cover, then a
 * title and a meta line in the row's 72px, Hairline rules starting where the
 * text starts.
 */
export function TrackRowsSkeleton({ rows = 5 }: { rows?: number }) {
  // Title and meta widths vary a little, so the list reads as a list.
  const widths = ["w-3/5", "w-2/5", "w-1/2", "w-2/3", "w-[45%]"];
  return (
    <div aria-hidden className="w-full">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="group flex items-center gap-4 sm:px-2">
          <Skeleton className="size-14 shrink-0" />
          <div className="flex min-h-[4.5rem] min-w-0 flex-1 flex-col justify-center gap-0.5 self-stretch border-t py-3 group-first:border-t-0">
            <SkeletonText line="h-6" className={cn("h-4", widths[i % widths.length])} />
            <SkeletonText line="h-5" className="h-3.5 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * A grid of covers on its way (Recently played, the grid views): the square
 * art at the column's width, a title in Lora and a Dusk line.
 */
export function CoverGridSkeleton({
  tiles = 4,
  className = "grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4",
}: {
  tiles?: number;
  className?: string;
}) {
  return (
    <div aria-hidden className={className}>
      {Array.from({ length: tiles }, (_, i) => (
        <div key={i} className="space-y-3">
          <Skeleton className="aspect-square w-full rounded-xl" />
          {/* The title in Lora at 22px a line, then the 20px meta line. */}
          <div className="space-y-1">
            <SkeletonText line="h-[22px]" className="h-4 w-4/5" />
            <SkeletonText line="h-5" className="h-3.5 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Discover's shelves on their way: a heading, then a row of covers. */
export function ShelvesSkeleton() {
  return (
    <div className="space-y-10" aria-hidden>
      {[0, 1].map((row) => (
        <div key={row} className="space-y-4">
          <Skeleton className="h-6 w-40" />
          <div className="flex gap-4 overflow-hidden">
            {[...Array(5)].map((_, i) => (
              <Skeleton key={i} className="aspect-square w-36 shrink-0 rounded-xl sm:w-44" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Discover's filtered results on their way. */
export function ResultsSkeleton() {
  return (
    <div className="space-y-3" aria-hidden>
      {[...Array(5)].map((_, i) => (
        <Skeleton key={i} className="h-16 border" />
      ))}
    </div>
  );
}
