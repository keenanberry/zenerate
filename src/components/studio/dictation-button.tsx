"use client";

import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The microphone beside a studio field's send button. Pressed while
 * listening, so assistive tech hears "Speak your request, pressed" and
 * knows a second press stops it.
 */
export function DictationButton({
  listening,
  onToggle,
  disabled,
  className,
}: {
  listening: boolean;
  onToggle: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      onClick={onToggle}
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? "Stop listening" : "Speak your request"}
      title={listening ? "Stop listening" : "Speak your request"}
      className={cn(
        "text-muted-foreground",
        listening &&
          "bg-primary/15 text-primary ring-1 ring-primary/40 hover:bg-primary/20 hover:text-primary motion-safe:animate-pulse dark:hover:bg-primary/20",
        className,
      )}
    >
      {listening ? <Square className="size-3.5 fill-current" aria-hidden /> : <Mic aria-hidden />}
    </Button>
  );
}
