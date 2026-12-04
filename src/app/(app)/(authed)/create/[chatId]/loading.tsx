import Link from "next/link";
import { ArrowUp, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LoadingStatus, Skeleton } from "@/components/skeleton";

/**
 * The studio while a chat opens. `data-studio` pins the shell to the
 * viewport as the studio does, so nothing shifts when the chat arrives, and
 * the bottom bar stays away (the composer owns the bottom of the screen).
 * The way back to Create and the composer are drawn at once; the title and
 * the conversation pulse. The composer takes no focus until the chat is
 * here, so the keyboard cannot open on a field about to be replaced.
 */
export default function StudioLoading() {
  return (
    <div
      data-studio
      className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]"
    >
      <LoadingStatus />
      <div className="flex min-h-0 flex-col">
        <div className="flex items-start gap-1">
          <Button
            asChild
            variant="ghost"
            size="icon"
            className="-ml-2 h-10 w-10 shrink-0 text-muted-foreground md:hidden"
          >
            <Link href="/create" aria-label="Back to Create">
              <ChevronLeft className="size-5" aria-hidden />
            </Link>
          </Button>
          {/* ChatHeader's row: the title, and Delete's place at its right. */}
          <div className="flex min-w-0 flex-1 items-center gap-2 pb-3">
            <Skeleton className="h-4 w-40" />
            <div className="ml-auto h-10 w-10 shrink-0 sm:h-8 sm:w-8" />
          </div>
        </div>

        <div aria-hidden className="min-h-0 flex-1 space-y-6 overflow-hidden">
          <Skeleton className="ml-auto h-11 w-3/5 rounded-xl" />
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-3.5 w-2/5" />
          </div>
        </div>

        <div aria-hidden className="relative pt-3">
          <Textarea
            readOnly
            tabIndex={-1}
            rows={1}
            placeholder="Ask for a change"
            className="pointer-events-none max-h-40 min-h-12 resize-none py-3 pr-14 text-base"
          />
          <span className="absolute right-2 bottom-2 flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground opacity-50">
            <ArrowUp className="size-4" />
          </span>
        </div>
      </div>

      {/* The canvas, from md. */}
      <div aria-hidden className="hidden min-h-0 flex-col rounded-xl border bg-card md:flex">
        <div className="border-b px-6 pt-5 pb-4 sm:px-8">
          <span className="text-xs font-medium tracking-[0.06em] text-muted-foreground uppercase">
            Script
          </span>
        </div>
        <div className="space-y-3 px-6 py-6 sm:px-8 sm:py-8">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    </div>
  );
}
