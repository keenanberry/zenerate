import { LoadingStatus, Skeleton, SkeletonText } from "@/components/skeleton";
import { MeditationParentLinkPreview } from "@/components/back-origin";

/**
 * A meditation the moment it is opened: the eyebrow back to where it was
 * opened from, then the cover, the meta line, the title, Play and the
 * description pulsing where the page draws them (full width on a phone, the
 * 160px cover beside them from `sm`), so each fills its outline in place.
 */
export default function MeditationLoading() {
  return (
    <div className="mx-auto min-h-dvh max-w-3xl space-y-8">
      <LoadingStatus />
      <div className="space-y-3">
        <MeditationParentLinkPreview />
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-8">
          <Skeleton className="aspect-square w-full rounded-xl sm:size-40" />
          <div className="min-w-0 flex-1 space-y-6">
            <div className="space-y-1.5">
              <SkeletonText line="h-5" className="h-3.5 w-32" />
              <SkeletonText line="h-8" className="h-6 w-3/4" />
            </div>
            <Skeleton className="h-12 w-full rounded-full sm:w-36" />
            <div aria-hidden className="max-w-[60ch] space-y-2">
              <Skeleton className="h-3.5 w-full" />
              <Skeleton className="h-3.5 w-11/12" />
              <Skeleton className="h-3.5 w-3/5" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
