"use client";

import { useRef, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { MeditationCover } from "@/components/meditation-cover";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { coversLeftLabel, DIFFERENT_COVER_PROMPT } from "@/lib/cover/left";
import { cn } from "@/lib/utils";
import { useStudio } from "./studio-context";

/**
 * A studio cover that opens large when pressed, so the person can judge it
 * before spending one of the meditation's covers on another. The dialog
 * shows the full image, how many covers are left, and a button that hands
 * the composer "Make a different cover: " to finish in their own words.
 */
export function CoverViewer({
  meditationId,
  url,
  children,
  className,
}: {
  meditationId: string;
  url: string;
  /** The cover as it sits on the page: the dialog's trigger. */
  children: ReactNode;
  className?: string;
}) {
  const { coversLeft, composeMessage, status, details } = useStudio();
  const title = details?.title ?? "";
  const tags = details?.tags ?? [];
  const [open, setOpen] = useState(false);
  // Set when the dialog closes for the composer, which then keeps the focus
  // rather than it going back to the cover.
  const toComposer = useRef(false);
  const live = status === "submitted" || status === "streaming";
  const left = coverLeftOrNull(coversLeft);
  const label = coversLeftLabel(left);
  const canAsk = left !== 0 && !live;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="View the cover larger"
          className={cn(
            "cursor-zoom-in rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
            className,
          )}
        >
          {children}
        </button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          if (!toComposer.current) return;
          toComposer.current = false;
          event.preventDefault();
          composeMessage(DIFFERENT_COVER_PROMPT);
        }}
        className="gap-4 bg-card p-3 sm:max-w-[min(36rem,calc(100%-2rem))] sm:p-4"
      >
        {/* Over the photo, so it needs its own ground to be seen on any picture. */}
        <DialogClose asChild>
          <Button
            type="button"
            size="icon"
            variant="secondary"
            className="absolute top-5 right-5 z-10 size-8 rounded-full bg-background/80 sm:top-6 sm:right-6"
            aria-label="Close"
          >
            <X aria-hidden />
          </Button>
        </DialogClose>
        <MeditationCover
          id={meditationId}
          tags={tags}
          title={title}
          size={1024}
          decorative={false}
          coverUrl={url}
          className="h-auto w-full"
        />
        <div className="flex flex-wrap items-end justify-between gap-3 px-1 pb-1">
          <div className="min-w-0 space-y-1">
            <DialogTitle className="font-serif text-lg font-medium">{title || "Cover"}</DialogTitle>
            <DialogDescription>{label ?? "The cover for this meditation."}</DialogDescription>
          </div>
          {canAsk && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                toComposer.current = true;
                setOpen(false);
              }}
            >
              <RefreshCw aria-hidden />
              Try a different cover
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function coverLeftOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" ? value : null;
}
