import { ChevronDown, Search } from "lucide-react";
import {
  AvatarSkeleton,
  LoadingStatus,
  ResultsSkeleton,
  ShelvesSkeleton,
} from "@/components/skeleton";
import { CategoryGrid } from "./category-grid";
import { DiscoverLoadingBody } from "./loading-body";

/**
 * Discover the moment it is tapped: the title, the search bar and the
 * category tiles are the page's own (none of them waits on data); only the
 * shelves pulse. Opened with filters, it pulses the results instead. The
 * search bar is drawn, not live: text typed into it would be lost when the
 * page replaces it, so it takes no focus until then. For the same reason the
 * tiles come without their photos, which arrive with the page: a photo drawn
 * here is a second <img> that a phone decodes and paints again, so the tiles
 * flashed (ZEN-37).
 */
export default function DiscoverLoading() {
  return (
    <div className="space-y-10">
      <LoadingStatus />
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-4">
            <h1 className="font-serif text-2xl font-medium tracking-tight">Discover</h1>
            <AvatarSkeleton />
          </div>
          <p className="text-muted-foreground">
            Meditations people made here and chose to share.
          </p>
        </div>
        <SearchOutline />
      </div>
      <DiscoverLoadingBody
        browse={
          <>
            {/* The tiles without their photos: the page draws each photo once. */}
            <CategoryGrid photos={false} />
            <ShelvesSkeleton />
          </>
        }
        results={<ResultsSkeleton />}
      />
    </div>
  );
}

/** DiscoverSearch's field and filters at their sizes, with nothing to operate. */
function SearchOutline() {
  return (
    <div aria-hidden className="space-y-3">
      <div className="relative flex h-12 items-center rounded-xl border border-input pl-11 text-base text-muted-foreground dark:bg-input/30">
        <Search className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2" />
        Search meditations…
      </div>
      <div className="flex gap-2">
        {["Tag", "Type", "Length"].map((label) => (
          <div
            key={label}
            className="flex h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-input px-3 py-2 text-sm whitespace-nowrap text-muted-foreground md:h-9 md:w-40 md:flex-none dark:bg-input/30"
          >
            <span className="truncate">{label}</span>
            <ChevronDown className="size-4 shrink-0 opacity-50" />
          </div>
        ))}
      </div>
    </div>
  );
}
