"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  dictationErrorMessage,
  joinDictation,
  transcriptOf,
  type SpokenResult,
} from "@/lib/speech/dictation";

/**
 * Talk a request into a text field (ZEN-45). The browser's own recognizer
 * listens; what it hears is written into the field live, after whatever was
 * already typed, so the person can read it, fix it and send it as if they
 * had typed it. Nothing is sent by speaking.
 *
 * `supported` is false on the server, before hydration and in browsers
 * without the Web Speech API (Firefox), so the button only ever appears
 * where it works.
 */

interface RecognitionEvent {
  readonly results: ArrayLike<SpokenResult>;
}

interface RecognitionErrorEvent {
  readonly error: string;
}

interface Recognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => Recognition;

function recognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscription = () => () => {};

interface Options {
  /** The field's current text: listening starts after it. */
  text: string;
  /** Writes the field's text as speech arrives. */
  setText: (text: string) => void;
  maxChars: number;
}

export function useDictation({ text, setText, maxChars }: Options) {
  const supported = useSyncExternalStore(
    noSubscription,
    () => recognitionConstructor() !== null,
    () => false,
  );
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognition = useRef<Recognition | null>(null);

  // The latest setter, so a recognizer started before a re-render still
  // writes through the current one.
  const setTextRef = useRef(setText);
  useEffect(() => {
    setTextRef.current = setText;
  }, [setText]);

  const stop = useCallback(() => {
    recognition.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionConstructor();
    if (!Ctor || recognition.current) return;
    const base = text;
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = navigator.language || "en-US";
    r.onresult = (event) => {
      setTextRef.current(joinDictation(base, transcriptOf(event.results), maxChars));
    };
    r.onerror = (event) => {
      setError(dictationErrorMessage(event.error));
    };
    r.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    recognition.current = r;
    setError(null);
    try {
      r.start();
      setListening(true);
    } catch {
      recognition.current = null;
      setError(dictationErrorMessage("unknown"));
    }
  }, [text, maxChars]);

  const toggle = useCallback(() => {
    if (recognition.current) stop();
    else start();
  }, [start, stop]);

  // Leaving the page turns the microphone off.
  useEffect(() => () => recognition.current?.abort(), []);

  return { supported, listening, error, toggle, stop };
}
