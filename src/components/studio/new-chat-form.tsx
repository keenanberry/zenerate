"use client";

import { useState, useTransition, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MAX_MESSAGE_CHARS } from "@/lib/ai/quota";
import { createChat } from "@/lib/chat/actions";
import { DictationButton } from "./dictation-button";
import { firstMessageKey } from "./studio-context";
import { useDictation } from "./use-dictation";
import { PLACEHOLDER_EXAMPLES, useTypedPlaceholder } from "./use-typed-placeholder";

/** What the field says when the examples are not typing: the label, as the chat's composer says it. */
const STILL_PLACEHOLDER = "Describe the meditation you want";

/**
 * The studio's front door: one input. Sending creates the chat and moves to
 * it, and the chat page sends the request, so the stream is watched where
 * it is shown.
 */
export function NewChatForm() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dictation = useDictation({ text, setText, maxChars: MAX_MESSAGE_CHARS });
  const typed = useTypedPlaceholder(
    PLACEHOLDER_EXAMPLES,
    STILL_PLACEHOLDER,
    text === "" && dictation.state === "idle",
  );
  const placeholder =
    dictation.state === "recording"
      ? "Listening…"
      : dictation.state === "transcribing"
        ? "Writing down what you said…"
        : typed;

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const request = text.trim();
    if (!request || pending) return;
    dictation.cancel();
    setError(null);
    startTransition(async () => {
      try {
        const { id } = await createChat();
        sessionStorage.setItem(firstMessageKey(id), request);
        router.push(`/create/${id}`);
      } catch {
        setError("That didn't go through. Try again in a moment.");
      }
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="relative">
        <label htmlFor="studio-request" className="sr-only">
          Describe the meditation you want
        </label>
        <Textarea
          id="studio-request"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          maxLength={MAX_MESSAGE_CHARS}
          autoFocus
          placeholder={placeholder}
          className={
            dictation.supported
              ? "min-h-32 resize-none px-4 py-3.5 pr-28 text-base md:text-base"
              : "min-h-32 resize-none px-4 py-3.5 pr-16 text-base md:text-base"
          }
        />
        {dictation.supported && (
          <DictationButton
            state={dictation.state}
            onToggle={dictation.toggle}
            disabled={pending}
            className="absolute right-14 bottom-3"
          />
        )}
        <Button
          type="submit"
          size="icon"
          disabled={!text.trim() || pending}
          className="absolute right-3 bottom-3"
          aria-label="Start"
        >
          {pending ? <Loader2 className="motion-safe:animate-spin" aria-hidden /> : <ArrowUp aria-hidden />}
        </Button>
      </div>
      <p aria-live="polite" className="sr-only">
        {dictation.state === "recording"
          ? "Recording. Speak your request, then press stop."
          : dictation.state === "transcribing"
            ? "Writing down what you said."
            : ""}
      </p>
      {(error ?? dictation.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error ?? dictation.error}
        </p>
      )}
    </form>
  );
}
