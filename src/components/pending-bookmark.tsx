"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { applyBookmarkIntent } from "@/lib/auth/return-to";
import {
  bookmarkPending,
  forgetBookmarkOverride,
  setBookmark,
  setBookmarkOverride,
  setBookmarkPending,
} from "@/lib/meditation/bookmark-state";

/**
 * Saves the bookmark a signed-out tap asked for, once signed in, and drops
 * the request from the address (return-to.ts). Mounted by the in-app shell for
 * a signed-in visitor, inside a Suspense boundary for useSearchParams. Renders
 * nothing.
 */
export function PendingBookmark() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    applyBookmarkIntent(
      { pathname, search: `?${searchParams.toString()}`, hash: window.location.hash },
      (href) => router.replace(href, { scroll: false }),
      (meditationId) => {
        if (bookmarkPending(meditationId)) return;
        setBookmarkOverride(meditationId, true);
        setBookmarkPending(meditationId, true);
        void setBookmark(meditationId, true).then((result) => {
          setBookmarkPending(meditationId, false);
          if (result === "ok") {
            // As a tap does: the Library's Bookmarks count is in the router cache.
            router.refresh();
            return;
          }
          // Not "unsaved": it may have been saved before. The page's own state stands.
          forgetBookmarkOverride(meditationId);
          toast.error("Couldn't save for later");
        });
      },
    );
  }, [pathname, searchParams, router]);

  return null;
}
