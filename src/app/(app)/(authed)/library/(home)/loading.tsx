import { InstallCard } from "@/components/install/install-card";
import { LibraryRows } from "@/components/library/library-rows";
import { installCardState } from "@/lib/install/card-state";
import { siteUrl } from "@/lib/seo/metadata";
import {
  AvatarSkeleton,
  CoverGridSkeleton,
  LoadingStatus,
} from "@/components/skeleton";

/**
 * The Library the moment its tab is tapped: the title and the places are
 * the page's own, ready to tap; their counts, the avatar and Recently played
 * pulse in their places. The install card is decided as the page decides
 * it (headers and a cookie, no data), so it is already where it will be.
 *
 * It sits in the `(home)` group with the page, not beside the places'
 * folders: a prefetch stops at the first loading state in the new part of
 * the tree, so here it would stand in for Favorites or Collections too.
 */
export default async function LibraryLoading() {
  const install = await installCardState();
  return (
    <div className="space-y-10">
      <LoadingStatus />
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-serif text-2xl font-medium tracking-tight">Library</h1>
        <AvatarSkeleton />
      </div>

      <InstallCard
        siteUrl={siteUrl.href}
        initialPlatform={install.platform}
        initialDismissed={install.dismissed}
      />

      <div className="grid gap-10 md:grid-cols-[18rem_minmax(0,1fr)] md:items-start">
        <LibraryRows counts={null} />
        <section aria-labelledby="recently-played-title" className="space-y-6">
          <h2 id="recently-played-title" className="font-serif text-xl font-medium tracking-tight">
            Recently played
          </h2>
          <CoverGridSkeleton />
        </section>
      </div>
    </div>
  );
}
