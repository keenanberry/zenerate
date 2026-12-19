"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowUp,
  AudioLines,
  Clock,
  Loader2,
  MessagesSquare,
  Plus,
  RotateCcw,
  Square,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { MeditationCover } from "@/components/meditation-cover";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/quota";
import { MAKE_AUDIO_REPLY } from "@/lib/chat/replies";
import type { StudioUIMessage } from "@/lib/chat/tools";
import { cn } from "@/lib/utils";
import {
  audioStartedReplies,
  chatLimitResetLine,
  latestDetails,
  minutesLabel,
  offersAudioAtLimit,
  showsQuickReplies,
  type ChatError,
  type CoverState,
  type Details,
  type Draft,
  type StudioPart,
} from "./drafts";
import { AudioCard } from "./audio-card";
import { renderStudioPart } from "./parts";
import { DictationButton } from "./dictation-button";
import { CoverPlaceholder } from "./script-canvas";
import { QuickReplies } from "./quick-replies";
import { useStudio } from "./studio-context";
import { useDictation } from "./use-dictation";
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
  renderStatus,
}: {
  message: StudioUIMessage;
  drafts: Map<string, Draft>;
  details: Details | null;
  live: boolean;
  renderStatus: string | null;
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

  // The card is the source of truth for a render. Once it shows a failure,
  // the agent's "your audio is on its way" would contradict it, so it goes.
  const superseded = renderStatus === "failed" ? audioStartedReplies(message) : null;

  return (
    <div className="space-y-3">
      {message.parts.map((part, i) => {
        if (superseded?.has(i)) return null;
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

/**
 * A limit the studio reached: an expected outcome, so a neutral Card like
 * the "still on its way" one rather than an Ember error, and no Try again
 * (it could only be refused again). A new message is what the limit refuses,
 * and the "Make the audio" reply is one, so when the latest script has no
 * audio card yet the notice opens the card itself.
 */
function LimitNotice({
  icon: Icon,
  offerAudio,
  action,
  children,
}: {
  icon: LucideIcon;
  offerAudio: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { chatId, meditationId, addToolOutput } = useStudio();
  const [showCard, setShowCard] = useState(false);
  const canMakeAudio = offerAudio && !!meditationId;

  return (
    <div className="space-y-3">
      <div role="status" className="space-y-3 rounded-xl border bg-card px-5 py-4 text-sm">
        <p className="flex gap-2.5">
          <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="text-pretty">{children}</span>
        </p>
        {canMakeAudio && !showCard && (
          <div className="space-y-3 pl-6.5">
            <p className="text-muted-foreground">
              Your script is saved, and you can still make the audio from it.
            </p>
            <Button type="button" size="sm" onClick={() => setShowCard(true)} className="gap-2">
              <AudioLines aria-hidden />
              Make the audio
            </Button>
          </div>
        )}
        {action && <div className="pl-6.5">{action}</div>}
      </div>
      {canMakeAudio && showCard && (
        <AudioCard chatId={chatId} meditationId={meditationId} addToolOutput={addToolOutput} />
      )}
    </div>
  );
}

/** The daily chat ceiling, with when it resets. */
function ChatLimitNotice({ resetsAt, offerAudio }: { resetsAt: string | null; offerAudio: boolean }) {
  // Read once, so the line does not change under the reader.
  const [resetLine] = useState(() => chatLimitResetLine(resetsAt));
  return (
    <LimitNotice icon={Clock} offerAudio={offerAudio}>
      You&apos;ve reached today&apos;s message limit.{" "}
      <span className="text-muted-foreground">{resetLine}</span>
    </LimitNotice>
  );
}

/** The chat's length cap (MAX_CHAT_CONTEXT_CHARS): the way on is a new meditation. */
function ChatFullNotice({ offerAudio }: { offerAudio: boolean }) {
  return (
    <LimitNotice
      icon={MessagesSquare}
      offerAudio={offerAudio}
      action={
        <Button asChild size="sm" variant="outline" className="gap-2">
          <Link href="/create">
            <Plus aria-hidden />
            New meditation
          </Link>
        </Button>
      }
    >
      This conversation is as long as it can get.{" "}
      <span className="text-muted-foreground">Start a new meditation to keep going.</span>
    </LimitNotice>
  );
}

interface ChatProps {
  messages: StudioUIMessage[];
  drafts: Draft[];
  live: boolean;
  /** Waiting on the first token: nothing of the reply is on screen yet. */
  thinking: boolean;
  error: ChatError | null;
  /** The last saved message is a request with no reply: the turn may still be running. */
  unanswered: boolean;
  /** Sits above the conversation: the chat's title and Delete. */
  header?: ReactNode;
  /** Sits above the composer on a phone: the "Script updated" pill. */
  pill?: ReactNode;
  /** Text the studio asks the composer to hold (the cover dialog's "Try a different cover"). */
  compose?: { text: string; n: number } | null;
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
  compose,
  onSend,
  onRetry,
  onStop,
  className,
}: ChatProps) {
  const [input, setInput] = useState("");
  const dictation = useDictation({ text: input, setText: setInput, maxChars: MAX_MESSAGE_CHARS });
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const { scrollToEnd } = useFollowScroll(scrollRef, contentRef);
  const { renderStatus } = useStudio();
  const byId = new Map(drafts.map((d) => [d.toolCallId, d]));
  const details = latestDetails(messages);

  // Fill the composer when asked, with the cursor after the text, ready to
  // finish in the person's own words. The dialog that asks does so once it
  // has closed, and keeps its focus from going back to the cover.
  const [composed, setComposed] = useState(0);
  if (compose && compose.n !== composed) {
    setComposed(compose.n);
    setInput(compose.text);
  }
  useEffect(() => {
    if (!compose) return;
    const timer = setTimeout(() => {
      const field = inputRef.current;
      if (!field) return;
      field.focus();
      field.setSelectionRange(compose.text.length, compose.text.length);
    }, 50);
    return () => clearTimeout(timer);
  }, [compose]);

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const text = input.trim();
    if (!text || live) return;
    dictation.cancel();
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
            <Message
              key={message.id}
              message={message}
              drafts={byId}
              details={details}
              live={live}
              renderStatus={renderStatus}
            />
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
          {error?.kind === "limit" && (
            <ChatLimitNotice resetsAt={error.resetsAt} offerAudio={offersAudioAtLimit(messages)} />
          )}
          {error?.kind === "full" && <ChatFullNotice offerAudio={offersAudioAtLimit(messages)} />}
          {error?.kind === "failure" && (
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
            placeholder={
              dictation.state === "recording"
                ? "Listening…"
                : dictation.state === "transcribing"
                  ? "Writing down what you said…"
                  : messages.length
                  ? "Ask for a change"
                  : "Describe the meditation you want"
            }
            className={cn(
              "max-h-40 min-h-12 resize-none py-3 text-base",
              dictation.supported ? "pr-24" : "pr-14",
            )}
          />
          {dictation.supported && (
            <DictationButton
              state={dictation.state}
              onToggle={dictation.toggle}
              className="absolute right-11 bottom-2 size-8"
            />
          )}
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
        <p aria-live="polite" className="sr-only">
          {dictation.state === "recording"
            ? "Recording. Speak your message, then press stop."
            : dictation.state === "transcribing"
              ? "Writing down what you said."
              : ""}
        </p>
        {dictation.error && (
          <p role="alert" className="pt-2 text-sm text-destructive">
            {dictation.error}
          </p>
        )}
      </div>
    </div>
  );
}
