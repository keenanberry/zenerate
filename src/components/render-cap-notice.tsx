import { CalendarClock } from "lucide-react";
import { renderCapLines } from "@/lib/audio/render-cap";
import { cn } from "@/lib/utils";

/**
 * The monthly render cap, reached: a neutral notice, not an error. Shared by
 * the meditation page's panel and the studio's audio card so the two say
 * the same thing.
 */
export function RenderCapNotice({
  limit,
  resetsAt,
  className,
}: {
  limit: number;
  resetsAt: string;
  className?: string;
}) {
  const { used, next } = renderCapLines({ limit, resetsAt });
  return (
    <div role="status" className={cn("flex gap-3 rounded-lg border px-4 py-3 text-sm", className)}>
      <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="text-pretty">
        {used} <span className="text-muted-foreground">{next}</span>
      </p>
    </div>
  );
}
