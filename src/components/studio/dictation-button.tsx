"use client";

import { Loader2, Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DictationState } from "./use-dictation";

const LABEL: Record<DictationState, string> = {
  idle: "Speak your request",
  recording: "Stop recording",
  transcribing: "Writing down what you said",
};

/**
 * The microphone beside a studio field's send button. Pressed while
 * recording, so assistive tech hears that a second press stops it; busy
 * while the clip is being transcribed.
 */
export function DictationButton({
  state,
  onToggle,
  disabled,
  className,
}: {
  state: DictationState;
  onToggle: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const recording = state === "recording";
  const transcribing = state === "transcribing";
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      onClick={onToggle}
      disabled={disabled || transcribing}
      aria-pressed={recording}
      aria-busy={transcribing || undefined}
      aria-label={LABEL[state]}
      title={LABEL[state]}
      className={cn(
        "text-muted-foreground",
        recording &&
          "bg-primary/15 text-primary ring-1 ring-primary/40 hover:bg-primary/20 hover:text-primary motion-safe:animate-pulse dark:hover:bg-primary/20",
        className,
      )}
    >
      {recording ? (
        <Square className="size-3.5 fill-current" aria-hidden />
      ) : transcribing ? (
        <Loader2 className="motion-safe:animate-spin" aria-hidden />
      ) : (
        <Mic aria-hidden />
      )}
    </Button>
  );
}
