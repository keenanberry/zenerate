"use client";

import { useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { Bookmark } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  bookmarkLabel,
  bookmarkOverride,
  bookmarkPending,
  bookmarkTooltip,
  setBookmark,
  setBookmarkOverride,
  setBookmarkPending,
  subscribeBookmarks,
} from "@/lib/meditation/bookmark-state";
import { signInHref, withBookmarkIntent } from "@/lib/auth/return-to";
import { cn } from "@/lib/utils";

/** Sign in, then back to this page, where the bookmark is saved (return-to.ts). */
function signInToBookmark(meditationId: string) {
  const here = `${window.location.pathname}${window.location.search}`;
  return signInHref(withBookmarkIntent(here, meditationId));
}

/**
 * A meditation's bookmark (card ZEN-8), optimistic, as the heart is. The
 * state is shared by meditation id (bookmark-state.ts), so every control for
 * the same meditation agrees. Signed out, a tap goes to sign-in and back,
 * where the bookmark is saved (PendingBookmark).
 */
export function useBookmark(meditationId: string, initialBookmarked: boolean, isSignedIn: boolean) {
  const router = useRouter();
  const override = useSyncExternalStore(
    subscribeBookmarks,
    () => bookmarkOverride(meditationId),
    () => undefined,
  );
  const isPending = useSyncExternalStore(
    subscribeBookmarks,
    () => bookmarkPending(meditationId),
    () => false,
  );
  // Signed out there is nothing saved, whatever an earlier session in this
  // tab set (the store is also cleared on sign-in and sign-out).
  const isBookmarked = isSignedIn ? (override ?? initialBookmarked) : false;

  async function toggle() {
    if (!isSignedIn) {
      router.push(signInToBookmark(meditationId));
      return;
    }
    if (bookmarkPending(meditationId)) return;
    const next = !isBookmarked;
    setBookmarkOverride(meditationId, next);
    setBookmarkPending(meditationId, true);
    const result = await setBookmark(meditationId, next);
    setBookmarkPending(meditationId, false);
    if (result === "ok") {
      // The route handler's change never reaches the client router cache, so
      // a Back to the Library would show the old Bookmarks count. A refresh
      // clears that cache; the player keeps its audio in state, so playback
      // is not interrupted.
      router.refresh();
      return;
    }

    setBookmarkOverride(meditationId, isBookmarked);
    if (result === "signed_out") {
      router.push(signInToBookmark(meditationId));
    } else {
      // No success toast: the filled bookmark says it. A silent snap back
      // would read as a glitch, so the failure gets one.
      toast.error(next ? "Couldn't save for later" : "Couldn't remove from saved");
    }
  }

  return { isBookmarked, isPending, toggle };
}

interface BookmarkButtonProps {
  meditationId: string;
  isBookmarked: boolean;
  isSignedIn: boolean;
  /** The meditation's title, for the button's accessible name. */
  title?: string;
  className?: string;
}

export function BookmarkButton({
  meditationId,
  isBookmarked: initialBookmarked,
  isSignedIn,
  title,
  className,
}: BookmarkButtonProps) {
  const { isBookmarked, isPending, toggle } = useBookmark(meditationId, initialBookmarked, isSignedIn);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          onClick={(event) => {
            // Never the card's link underneath, whatever it is nested in.
            event.preventDefault();
            event.stopPropagation();
            void toggle();
          }}
          disabled={isPending}
          aria-pressed={isSignedIn ? isBookmarked : undefined}
          aria-label={bookmarkLabel(isBookmarked, title)}
          className={cn("h-10 w-10 sm:h-8 sm:w-8", className)}
        >
          <Bookmark
            aria-hidden
            className={cn(
              "h-4 w-4 motion-safe:transition-colors",
              isBookmarked && "fill-current text-primary",
            )}
          />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">
        <p>{bookmarkTooltip(isBookmarked)}</p>
      </TooltipContent>
    </Tooltip>
  );
}
