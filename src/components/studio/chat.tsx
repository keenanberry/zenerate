"use client";

import { useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Loader2, RotateCcw, Square, TriangleAlert } from "lucide-react";
import { MeditationCover } from "@/components/meditation-cover";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/quota";
import { MAKE_AUDIO_REPLY } from "@/lib/chat/replies";
import type { StudioUIMessage } from "@/lib/chat/tools";
import { cn } from "@/lib/utils";
import {
  latestDetails,
  minutesLabel,
  showsQuickReplies,
  type CoverState,
  type Details,
  type Draft,
  type StudioPart,
} from "./drafts";
import { renderStudioPart } from "./parts";
import { CoverPlaceholder } from "./script-canvas";
import { QuickReplies } from "./quick-replies";
import { useStudio } from "./studio-context";
import { useFollowScroll } from "./use-follow-scroll";

/**
 * The chip's cover: the photo, the quiet placeholder while one is on its
 * way, else the designed cover. A spinner sits over it while the draft is
 * written. The canvas carries the "Making a cover" announcement.
 */
export function DraftChipCover({
  id,
  details,
  title,
  cover,
  hasMeditation,
  writing,
}: {
  id: string;
  details: Details | null;
  title: string;
  cover: CoverState;
  hasMeditation: boolean;
  writing: boolean;
}) {
  if (cover.status === "expected") return <CoverPlaceholder size={40} />;
  return (
    <span className="relative shrink-0">
      <MeditationCover
        id={id}
        tags={details?.tags ?? []}
        title={details?.title ?? title}
        size={40}
        coverUrl={hasMeditation ? cover.url : null}
      />
      {writing && (
        <span className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="size-4 text-foreground motion-safe:animate-spin" aria-hidden />
        </span>
      )}
    </span>
  );
}

/**
 * Compact stand-in for a script in the chat; the script itself lives in the
 * canvas. It carries the meditation's cover and title, so it reads as the
 * thing being made rather than as a file (task 50).
 */
function DraftChip({
  draft,
  details,
  live,
}: {
  draft: Draft | undefined;
  details: Details | null;
  live: boolean;
}) {
  const { openCanvas, meditationId, cover } = useStudio();

  if (!draft) {
    // A writeScript the server refused. The agent says why in its reply.
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <TriangleAlert className="size-3.5 shrink-0 text-candle" aria-hidden />
        This draft could not be saved.
      </p>
    );
  }

  const writing = !draft.saved && live;
  const length = draft.estimate
    ? minutesLabel(draft.estimate.estimatedSeconds)
    : draft.durationMinutes
      ? `${draft.durationMinutes} min`
      : null;
  const label = writing ? `Writing draft ${draft.number}` : `Draft ${draft.number}`;

  return (
    <button
      type="button"
      onClick={openCanvas}
      className={cn(
        "inline-flex max-w-full items-center gap-3 rounded-lg border bg-card p-2 pr-4 text-left",
        "hover:bg-card-hover focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
        "motion-safe:transition-colors",
      )}
    >
      <DraftChipCover
        id={meditationId ?? draft.toolCallId}
        details={details}
        title={label}
        // The meditation's current cover, as on the canvas: on a phone,
        // where the canvas is a closed sheet, this is where it shows.
        cover={cover}
        hasMeditation={!!meditationId}
        writing={writing}
      />
      <span className="min-w-0">
        {details && (
          <span className="block truncate font-serif text-base leading-snug font-medium">
            {details.title}
          </span>
        )}
        <span
          className={cn(
            "block text-sm tabular-nums",
            details ? "text-muted-foreground" : "font-medium",
          )}
        >
          {label}
          {length && <span className="text-muted-foreground"> · {length}</span>}
          {!draft.saved && !live && <span className="text-candle"> · Not saved</span>}
        </span>
      </span>
    </button>
  );
}

function MessagePart({
  part,
  drafts,
  details,
  live,
}: {
  part: StudioPart;
  drafts: Map<string, Draft>;
  details: Details | null;
  live: boolean;
}): ReactNode {
  switch (part.type) {
    case "text":
      return part.text.trim() ? (
        <p className="wrap-break-word whitespace-pre-wrap">{part.text}</p>
      ) : null;
    case "tool-writeScript": {
      const draft = drafts.get(part.toolCallId);
      // A write a later one in the same message replaced draws nothing.
      if (!draft && part.state !== "output-error") return null;
      return <DraftChip draft={draft} details={details} live={live} />;
    }
    case "tool-setDetails":
      return part.state === "output-available" ? (
        <p className="text-sm text-muted-foreground">
          Named it <span className="font-serif text-foreground">{part.output.title}</span>
        </p>
      ) : null;
    default:
      return renderStudioPart(part);
  }
}

function Message({
  message,
  drafts,
  details,
  live,
}: {
  message: StudioUIMessage;
  drafts: Map<string, Draft>;
  details: Details | null;
  live: boolean;
}) {
  if (message.role === "user") {
    const text = message.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n");
    return (
      // A quiet Card surface, not a Secondary slab: the person's words should
      // not be the brightest thing on screen (task 50).
      <div className="ml-auto max-w-[85%] rounded-xl border bg-card px-4 py-2.5 wrap-break-word whitespace-pre-wrap text-foreground">
        {text}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {message.parts.map((part, i) => {
        const rendered = <MessagePart part={part} drafts={drafts} details={details} live={live} />;
        return rendered ? <div key={i}>{rendered}</div> : null;
      })}
    </div>
  );
}

function Thinking() {
  return (
    <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
      <span className="flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="size-1.5 rounded-full bg-primary/70 motion-safe:animate-pulse"
            style={{ animationDelay: `${i * 200}ms` }}
          />
        ))}
      </span>
      Thinking
    </p>
  );
}

interface ChatProps {
  messages: StudioUIMessage[];
  drafts: Draft[];
  live: boolean;
  /** Waiting on the first token: nothing of the reply is on screen yet. */
  thinking: boolean;
  error: { message: string; rateLimited: boolean } | null;
  /** The last saved message is a request with no reply: the turn may still be running. */
  unanswered: boolean;
  /** Sits above the conversation: the chat's title and Delete. */
  header?: ReactNode;
  /** Sits above the composer on a phone: the "Script updated" pill. */
  pill?: ReactNode;
  onSend: (text: string) => void;
  onRetry: () => void;
  onStop: () => void;
  className?: string;
}

export function Chat({
  messages,
  drafts,
  live,
  thinking,
  error,
  unanswered,
  header,
  pill,
  onSend,
  onRetry,
  onStop,
  className,
}: ChatProps) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const { scrollToEnd } = useFollowScroll(scrollRef, contentRef);
  const byId = new Map(drafts.map((d) => [d.toolCallId, d]));
  const details = latestDetails(messages);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || live) return;
    onSend(text);
    setInput("");
    scrollToEnd();
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends and Shift+Enter breaks the line, except mid-composition
    // (an IME's Enter picks a candidate, it does not mean "send").
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  }

  return (
    <div className={cn("flex min-h-0 flex-col", className)}>
      {header}
      {/* Scrolls one way only. Overflow on one axis makes the other `auto`
          too, so the player's halo, which spills past its card by design,
          used to scroll the chat sideways. The 16px bleed into the gutter
          gives the halo and focus rings room before the clip, and the halo
          spills no further sideways than that, so the clip leaves no edge. */}
      <div
        ref={scrollRef}
        className="-mx-4 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-4 [&_.player-halo]:-inset-x-4!"
      >
        <div ref={contentRef} className="space-y-6 pb-6">
          {messages.map((message) => (
            <Message key={message.id} message={message} drafts={byId} details={details} live={live} />
          ))}
          {showsQuickReplies(messages, live) && (
            <QuickReplies
              firstDraft={drafts.filter((d) => d.saved).length === 1}
              onMakeAudio={() => {
                onSend(MAKE_AUDIO_REPLY);
                scrollToEnd();
              }}
              onChange={() => inputRef.current?.focus()}
            />
          )}
          {thinking && <Thinking />}
          {unanswered && !live && !error && (
            <div className="space-y-3 rounded-xl border bg-card px-5 py-4 text-sm">
              <p className="text-muted-foreground">
                The reply to this may still be on its way. Reload in a moment to see it.
              </p>
              <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
                <RotateCcw aria-hidden />
                Reload
              </Button>
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/10 px-5 py-4 text-sm"
            >
              <p>{error.message}</p>
              <Button size="sm" variant="outline" onClick={onRetry}>
                <RotateCcw aria-hidden />
                Try again
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* In the flow, not floating, so it never covers the newest message. */}
      {pill && <div className="flex justify-center pt-3 md:hidden">{pill}</div>}
      <div className="pt-3">
        <form onSubmit={submit} className="relative">
          <label htmlFor="studio-message" className="sr-only">
            Message
          </label>
          <Textarea
            id="studio-message"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            maxLength={MAX_MESSAGE_CHARS}
            rows={1}
            placeholder={messages.length ? "Ask for a change" : "Describe the meditation you want"}
            className="max-h-40 min-h-12 resize-none py-3 pr-14 text-base"
          />
          {live ? (
            <Button
              type="button"
              size="icon"
              variant="outline"
              onClick={onStop}
              className="absolute right-2 bottom-2 size-8"
              aria-label="Stop"
            >
              <Square className="size-3.5 fill-current" aria-hidden />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              disabled={!input.trim()}
              className="absolute right-2 bottom-2 size-8"
              aria-label="Send"
            >
              <ArrowUp aria-hidden />
            </Button>
          )}
        </form>
      </div>
    </div>
  );
}
