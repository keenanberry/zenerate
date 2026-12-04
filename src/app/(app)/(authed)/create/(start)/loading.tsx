import { ArrowUp } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { AvatarSkeleton, LoadingStatus, Skeleton, SkeletonText } from "@/components/skeleton";

/**
 * Create the moment its tab is tapped: the question and the field are the
 * page's own; the Recent drafts pulse. The field is drawn, not live: text
 * typed into it would be lost when the page replaces it.
 *
 * It sits in the `(start)` group with the page, not beside `[chatId]`: a
 * prefetch stops at the first loading state in the new part of the tree, so
 * here it would stand in for the studio opened from a meditation's menu.
 */
export default function CreateLoading() {
  return (
    <div className="mx-auto max-w-2xl space-y-14">
      <LoadingStatus />
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-4">
            <h1 className="font-serif text-[clamp(2rem,5vw,3rem)] leading-[1.15] font-medium tracking-[-0.01em] text-balance">
              What meditation would you like?
            </h1>
            <AvatarSkeleton />
          </div>
          <p className="max-w-[60ch] text-muted-foreground">
            Say it in a sentence: what it is for, and how long. The script is
            written as you watch, and you change it by asking.
          </p>
        </div>
        <div aria-hidden className="relative">
          <Textarea
            readOnly
            tabIndex={-1}
            placeholder="Describe the meditation you want"
            className="pointer-events-none min-h-32 resize-none px-4 py-3.5 pr-16 text-base md:text-base"
          />
          <span className="absolute right-3 bottom-3 flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground opacity-50">
            <ArrowUp className="size-4" />
          </span>
        </div>
      </div>

      <div aria-hidden className="space-y-4">
        <SkeletonText line="h-4" className="h-3 w-14" />
        <div className="divide-y border-y">
          {["w-3/5", "w-2/5", "w-1/2"].map((width) => (
            <div key={width} className="flex items-center justify-between gap-4 py-3.5">
              <SkeletonText line="h-6" className={`h-4 ${width}`} />
              <Skeleton className="h-3.5 w-12" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
