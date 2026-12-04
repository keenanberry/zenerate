import { ParentLink } from "@/components/parent-link";
import {
  LoadingStatus,
  Skeleton,
  SkeletonText,
  TrackRowsSkeleton,
} from "@/components/skeleton";

/**
 * A collection the moment it is opened: the eyebrow back to Collections is
 * its own; the artwork, the name, the count and the list pulse where the
 * page puts them.
 */
export default function CollectionLoading() {
  return (
    <div className="min-h-dvh space-y-10">
      <LoadingStatus />
      <div className="space-y-3">
        <ParentLink href="/library/collections">Collections</ParentLink>
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end">
          <Skeleton className="size-40 shrink-0 rounded-xl" />
          <div className="min-w-0 space-y-2">
            <SkeletonText line="h-8" className="h-6 w-48" />
            <SkeletonText line="h-5" className="h-3.5 w-28" />
          </div>
        </div>
      </div>
      <TrackRowsSkeleton />
    </div>
  );
}
