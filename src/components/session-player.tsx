"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SignInLink } from "@/components/sign-in-link";
import {
  AudioLines,
  ChevronDown,
  Download,
  Heart,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ScrollText,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { BottomSheetHeader } from "@/components/ui/bottom-sheet";
import {
  ResponsiveMenu,
  ResponsiveMenuContent,
  ResponsiveMenuItem,
  ResponsiveMenuTrigger,
} from "@/components/ui/responsive-menu";
import { MeditationCover } from "@/components/meditation-cover";
import { RatingPrompt } from "@/components/rating-prompt";
import { useMeditationPage } from "@/components/meditation-page";
import { SEEK_OFFSET_SECONDS } from "@/components/use-media-session";
import {
  formatTime,
  useWaveformPlayer,
} from "@/components/use-waveform-player";
import { cn } from "@/lib/utils";
import type { Waveform } from "@/lib/meditation/types";
import { getMeditationAudio } from "@/lib/meditation/actions";
import {
  nextPromptPhase,
  promptDismissedKey,
  reachedEnd,
  type PromptPhase,
} from "@/lib/meditation/rating-display";

interface SessionPlayerProps {
  audioUrl: string;
  /** Peaks to draw before any audio loads; the audio then streams on play (task 60). */
  waveform: Waveform | null;
  meditationId: string;
  title: string;
  tags: string[];
  /** The generated cover's public URL; null draws the designed cover. */
  coverUrl?: string | null;
  /** "Sleep · 20 min", under the title. */
  meta: string;
  /** Signed in: downloads, favourites and play counts. */
  isSignedIn: boolean;
  /** Whether the page has a script for "Show script" to open. */
  hasScript: boolean;
}

/**
 * The meditation page's player (task 55): one Play on the page, and a
 * session view that takes the screen while it plays.
 *
 * The view is an overlay on the page, never a route, and it stays mounted
 * while minimized: hidden, not removed. That keeps one wavesurfer and one
 * <audio> element for the life of the page, so the lock screen (task 25),
 * play counting, the download and the script sync never rebind as the view
 * opens and closes, and minimizing never interrupts the audio.
 */
export function SessionPlayer({
  audioUrl,
  waveform,
  meditationId,
  title,
  tags,
  coverUrl,
  meta,
  isSignedIn,
  hasScript,
}: SessionPlayerProps) {
  // A fresh signed URL once the page has outlived this one (task 60).
  const refreshUrl = useCallback(
    () => getMeditationAudio(meditationId).then((audio) => audio.audio_url),
    [meditationId],
  );
  const player = useWaveformPlayer({
    audioUrl,
    waveform,
    refreshUrl,
    title,
    meditationId,
    coverUrl,
    trackPlays: isSignedIn,
    shape: {
      height: 28,
      barWidth: 2,
      barGap: 2,
      barRadius: 1,
      cursorWidth: 0,
      dragToSeek: true,
    },
    hover: false,
  });
  const { containerRef, isPlaying, currentTime, duration, started, ready, heard } = player;
  const page = useMeditationPage();
  const [open, setOpen] = useState(false);
  // A photo that failed falls back to the designed cover, which takes the
  // designed cover's fade.
  const [failedCover, setFailedCover] = useState<string | null>(null);
  const photo = !!coverUrl && failedCover !== coverUrl;
  const [menuOpen, setMenuOpen] = useState(false);
  const playRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const remaining = Math.max(0, duration - currentTime);

  // A counted play here lets the page's Ratings section offer its stars.
  const markListened = page?.markListened;
  useEffect(() => {
    if (heard) markListened?.();
  }, [heard, markListened]);

  // The rating prompt (card ZEN-6): once per page, when a listener who may
  // rate and has not reaches the end of a real listen. A rating had on this
  // page (even one cleared since) ends it; "Not now" holds for the session.
  const ownRating = page?.ownRating ?? null;
  const [prompt, setPrompt] = useState<PromptPhase>("idle");
  const nextPrompt = nextPromptPhase(
    prompt,
    {
      canRate: !!ownRating,
      stars: ownRating?.stars ?? null,
      listened: heard,
      finished: started && reachedEnd(currentTime, duration),
    },
    () => readDismissed(meditationId),
  );
  if (nextPrompt !== prompt) setPrompt(nextPrompt);
  const closePrompt = useCallback(
    (rated: boolean) => {
      if (!rated) writeDismissed(meditationId);
      setPrompt("done");
      // Inside the session view, focus goes back to the view.
      if (open) closeRef.current?.focus();
    },
    [meditationId, open],
  );
  const promptView = (placement: "session" | "page") =>
    ownRating && (
      <RatingPrompt
        title={title}
        placement={placement}
        rated={ownRating.stars !== null && !ownRating.isPending}
        onRate={ownRating.rate}
        onClose={closePrompt}
      />
    );

  function openSession() {
    setOpen(true);
    if (!isPlaying) player.play();
  }

  function closeSession() {
    setOpen(false);
  }

  // While open: the page behind does not scroll, focus starts on the
  // minimize button and stays in the view, Escape minimizes, and Space plays
  // and pauses. Closing hands focus back to the Play that opened it.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const overflow = root.style.overflow;
    root.style.overflow = "hidden";
    // A rating prompt that moved in from the page (it was showing while the
    // view was minimized) keeps the focus its own effect gave it.
    const prompt = dialogRef.current?.querySelector<HTMLElement>("[data-rating-prompt] [role=dialog]");
    (prompt ?? closeRef.current)?.focus();
    const playButton = playRef.current;
    return () => {
      root.style.overflow = overflow;
      playButton?.focus();
    };
  }, [open]);

  const { togglePlay } = player;
  useEffect(() => {
    if (!open || menuOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      // The "…" menu (a dropdown, or a bottom sheet on a phone) handles its
      // own keys; its Escape closes only the menu. By the time this runs the
      // menu may already have closed, so ask the event where it came from
      // rather than the menu's state.
      if (
        e.target instanceof Element &&
        e.target.closest("[role=menu], [data-slot=sheet-content]")
      ) {
        return;
      }
      // The rating prompt over the view keeps Tab inside itself and handles
      // its own Escape.
      const ratingPrompt = dialogRef.current?.querySelector<HTMLElement>("[data-rating-prompt]");
      if (e.key === "Tab") {
        trapFocus(e, ratingPrompt ?? dialogRef.current);
      } else if (ratingPrompt) {
        return;
      } else if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      } else if (
        e.key === " " &&
        !(e.target instanceof HTMLButtonElement) &&
        !(e.target instanceof HTMLAnchorElement)
      ) {
        e.preventDefault();
        togglePlay();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, menuOpen, togglePlay]);

  function onSeekKey(e: React.KeyboardEvent) {
    const step =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? SEEK_OFFSET_SECONDS
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? -SEEK_OFFSET_SECONDS
          : e.key === "Home"
            ? -Infinity
            : e.key === "End"
              ? Infinity
              : 0;
    if (!step) return;
    e.preventDefault();
    player.skip(Number.isFinite(step) ? step : step > 0 ? duration : -duration);
  }

  const downloadHref = `/api/audio/${meditationId}/download`;

  return (
    <>
      {/* Solid Primary, not the gradient: this opens the player, it is not
          the player (DESIGN.md, The One Gradient Rule). */}
      <Button
        ref={playRef}
        size="lg"
        onClick={openSession}
        aria-haspopup="dialog"
        className="h-12 w-full gap-2 text-base sm:w-auto sm:min-w-44 sm:px-8"
      >
        {!started ? (
          <>
            <Play className="size-4 fill-current" />
            Play
          </>
        ) : (
          <>
            {isPlaying ? (
              <AudioLines className="size-4" />
            ) : (
              <Play className="size-4 fill-current" />
            )}
            {isPlaying ? "Playing" : "Resume"}
            <span className="font-normal tabular-nums dark:opacity-80">
              · {formatTime(remaining)} left
            </span>
          </>
        )}
      </Button>

      {/* Always dark: a lights-down mode for eyes closed, in either theme.
          The `dark` class re-scopes every token inside it. */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        inert={!open}
        className={cn(
          "dark fixed inset-x-0 top-0 z-50 h-dvh text-foreground",
          // Visible at once on open, so focus can land in it; hidden only
          // once the fade-out ends on close.
          open
            ? "visible opacity-100 motion-safe:transition-opacity"
            : "invisible opacity-0 motion-safe:transition-[opacity,visibility]",
          "motion-safe:duration-300",
        )}
      >
        {/* From `sm` the view is a large centred panel over a dimmed page. */}
        <div
          aria-hidden
          onClick={closeSession}
          className="absolute inset-0 hidden bg-night/80 backdrop-blur-sm sm:block"
        />
        <div
          className={cn(
            "relative flex h-full flex-col overflow-hidden bg-night sm:mx-auto sm:mt-[5dvh] sm:h-[90dvh] sm:max-h-[52rem] sm:max-w-md sm:rounded-xl sm:border",
            open ? "translate-y-0" : "translate-y-6",
            "motion-safe:transition-transform motion-safe:duration-300",
          )}
        >
          {/* The cover fills the top of the view and fades to night through
              an alpha mask, which sets only transparency and adds no hue. A
              generated photo has light and detail a flat designed cover does
              not, so it is dimmed from the top and night arrives sooner: the
              round buttons and the transport keep their contrast over a
              bright sky. */}
          <MeditationCover
            id={meditationId}
            tags={tags}
            title={title}
            size={600}
            crop
            coverUrl={coverUrl}
            onImageError={() => setFailedCover(coverUrl ?? null)}
            className="absolute inset-x-0 top-0 h-[72%] w-full rounded-none sm:rounded-none"
          />
          <div
            aria-hidden
            className={cn(
              "absolute inset-0 bg-night",
              photo
                ? "[mask-image:linear-gradient(to_bottom,rgb(0_0_0/0.4),rgb(0_0_0/0.25)_20%,rgb(0_0_0/0.75)_42%,black_60%)]"
                : "[mask-image:linear-gradient(to_bottom,transparent_35%,black_66%)]",
            )}
          />

          <div className="relative flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))]">
            <RoundButton ref={closeRef} onClick={closeSession} label="Minimize">
              <ChevronDown className="size-5" />
            </RoundButton>
            <SessionMenu
              open={menuOpen}
              onOpenChange={setMenuOpen}
              meditationId={meditationId}
              title={title}
              tags={tags}
              coverUrl={coverUrl}
              meta={meta}
              trigger={
                <RoundButton label="More">
                  <MoreHorizontal className="size-5" />
                </RoundButton>
              }
            >
              <ResponsiveMenuItem asChild>
                {isSignedIn ? (
                  <a href={downloadHref}>
                    <Download />
                    Download
                  </a>
                ) : (
                  <SignInLink>
                    <Download />
                    Sign in to download
                  </SignInLink>
                )}
              </ResponsiveMenuItem>
              {isSignedIn && page && (
                <ResponsiveMenuItem
                  disabled={page.favorite.isPending}
                  onSelect={page.favorite.toggle}
                >
                  <Heart
                    className={cn(
                      page.favorite.isFavorited && "fill-current text-primary",
                    )}
                  />
                  {page.favorite.isFavorited
                    ? "Remove from favorites"
                    : "Add to favorites"}
                </ResponsiveMenuItem>
              )}
              {hasScript && page && (
                <ResponsiveMenuItem
                  onSelect={() => {
                    // The script follows the audio on the page.
                    closeSession();
                    page.revealScript();
                  }}
                >
                  <ScrollText />
                  Show script
                </ResponsiveMenuItem>
              )}
            </SessionMenu>
          </div>

          <div className="relative flex flex-1 items-center justify-center gap-10">
            <SkipButton
              onClick={() => player.skip(-SEEK_OFFSET_SECONDS)}
              label={`Back ${SEEK_OFFSET_SECONDS} seconds`}
            >
              <RotateCcw className="size-9" strokeWidth={1.5} />
            </SkipButton>
            <div className="relative">
              <div
                aria-hidden
                className="player-halo pointer-events-none absolute -inset-6 -z-10 rounded-full"
              />
              <button
                type="button"
                onClick={player.togglePlay}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="flex size-21 items-center justify-center rounded-full bg-linear-to-br from-gradient-start to-gradient-end text-gradient-foreground outline-none hover:brightness-110 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-[filter,transform] motion-safe:active:scale-95"
              >
                {isPlaying ? (
                  <Pause className="size-8 fill-current" />
                ) : (
                  <Play className="size-8 translate-x-0.5 fill-current" />
                )}
              </button>
            </div>
            <SkipButton
              onClick={() => player.skip(SEEK_OFFSET_SECONDS)}
              label={`Forward ${SEEK_OFFSET_SECONDS} seconds`}
            >
              <RotateCw className="size-9" strokeWidth={1.5} />
            </SkipButton>
          </div>

          <div className="relative px-6 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <p
              aria-hidden
              className="font-serif text-6xl leading-none tracking-tight tabular-nums"
            >
              {formatTime(remaining)}
            </p>
            {/* The waveform is the progress bar: it shows where the silences
                are. A slider for the keyboard and screen readers. */}
            <div
              ref={containerRef}
              role="slider"
              tabIndex={0}
              aria-label="Position"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(currentTime)}
              aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
              onKeyDown={onSeekKey}
              className={cn(
                "mt-4 h-7 w-full cursor-pointer rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                !ready && "bg-muted motion-safe:animate-pulse",
              )}
            />
            <div className="mt-2 flex justify-between text-xs text-muted-foreground tabular-nums">
              <span>{formatTime(currentTime)}</span>
              <span>
                <span aria-hidden>−</span>
                <span className="sr-only">Remaining </span>
                {formatTime(remaining)}
              </span>
            </div>
            <h2 className="mt-5 truncate font-serif text-xl font-medium">{title}</h2>
            {meta && (
              <p className="mt-1 text-sm text-muted-foreground tabular-nums">{meta}</p>
            )}
          </div>

          {prompt === "shown" && open && promptView("session")}
        </div>
      </div>

      {prompt === "shown" && !open && promptView("page")}
    </>
  );
}

/**
 * The session view's "…": a dropdown from `md` up, a bottom sheet below.
 * Either way it is portalled out of the view, so it carries `dark` itself
 * and stays lights-down in the light theme.
 */
export function SessionMenu({
  open,
  onOpenChange,
  meditationId,
  title,
  tags,
  coverUrl,
  meta,
  trigger,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  meditationId: string;
  title: string;
  tags: string[];
  coverUrl?: string | null;
  meta: string;
  trigger: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <ResponsiveMenu open={open} onOpenChange={onOpenChange}>
      <ResponsiveMenuTrigger asChild>{trigger}</ResponsiveMenuTrigger>
      <ResponsiveMenuContent
        align="end"
        className="dark min-w-48"
        title={`More for ${title}`}
        header={
          <BottomSheetHeader
            art={<MeditationCover id={meditationId} tags={tags} title={title} size={48} coverUrl={coverUrl} />}
            title={title}
            meta={meta}
          />
        }
      >
        {children}
      </ResponsiveMenuContent>
    </ResponsiveMenu>
  );
}

function RoundButton({
  label,
  className,
  ...props
}: React.ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      className={cn(
        "flex size-10 items-center justify-center rounded-full bg-night/55 text-foreground outline-none hover:bg-night/80 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-colors",
        className,
      )}
      {...props}
    />
  );
}

/** A circular arrow with the seconds set inside it. */
function SkipButton({
  label,
  children,
  onClick,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="relative flex size-12 items-center justify-center rounded-full text-foreground outline-none hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-colors"
    >
      {children}
      <span
        aria-hidden
        className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[38%] text-[0.625rem] font-semibold tabular-nums"
      >
        {SEEK_OFFSET_SECONDS}
      </span>
    </button>
  );
}

/** Keep Tab inside `root`, wrapping at either end. */
function trapFocus(e: KeyboardEvent, root: HTMLElement | null) {
  if (!root) return;
  const focusable = Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ),
  ).filter((el) => el.offsetParent !== null || el === document.activeElement);
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** sessionStorage can throw (private mode, blocked storage); treat that as unset. */
function readDismissed(meditationId: string): boolean {
  try {
    return sessionStorage.getItem(promptDismissedKey(meditationId)) === "1";
  } catch {
    return false;
  }
}

function writeDismissed(meditationId: string) {
  try {
    sessionStorage.setItem(promptDismissedKey(meditationId), "1");
  } catch {
    // Without storage, "Not now" still holds for this page.
  }
}
