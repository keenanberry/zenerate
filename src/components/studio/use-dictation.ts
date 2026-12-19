"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  MAX_RECORDING_SECONDS,
  dictationErrorMessage,
  joinDictation,
  microphoneProblem,
  recordingType,
  responseProblem,
  type DictationProblem,
} from "@/lib/speech/dictation";

/**
 * Talk a request into a text field (ZEN-45). The first press records from
 * the microphone; the second (or MAX_RECORDING_SECONDS) stops it and sends
 * the clip to /api/transcribe, which returns its text through the AI
 * Gateway. The text is added after whatever the field holds, for the person
 * to read, fix and send as if they had typed it. Nothing is sent by speaking.
 *
 * `supported` is false on the server, before hydration and in a browser that
 * cannot record, so the button only ever appears where it works.
 */

export type DictationState = "idle" | "recording" | "transcribing";

/** A clip shorter than this is a stray tap: dropped without a word. */
const MIN_CLIP_MS = 400;

const noSubscription = () => () => {};

function canRecord(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

interface Options {
  /** The field's current text: the transcript is added after it. */
  text: string;
  /** Writes the field's text once the transcript arrives. */
  setText: (text: string) => void;
  maxChars: number;
}

export function useDictation({ text, setText, maxChars }: Options) {
  const supported = useSyncExternalStore(noSubscription, canRecord, () => false);
  const [state, setState] = useState<DictationState>("idle");
  const [problem, setProblem] = useState<DictationProblem | null>(null);

  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<AbortController | null>(null);
  /** False once the recording is cancelled: its clip is then dropped. */
  const keep = useRef(true);

  // The latest text and setter, so a transcript that arrives after a
  // re-render (or after the person typed more) joins the current field.
  const latest = useRef({ text, setText });
  useEffect(() => {
    latest.current = { text, setText };
  }, [text, setText]);

  const release = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  const send = useCallback(
    async (clip: Blob) => {
      const controller = new AbortController();
      request.current = controller;
      setState("transcribing");
      try {
        const body = new FormData();
        body.append("audio", clip, "request");
        const res = await fetch("/api/transcribe", { method: "POST", body, signal: controller.signal });
        const json = (await res.json().catch(() => null)) as { text?: unknown; code?: unknown } | null;
        const failed = responseProblem(res.status, json?.code);
        if (failed) return setProblem(failed);
        const said = typeof json?.text === "string" ? json.text.trim() : "";
        if (!said) return setProblem("nothing-heard");
        latest.current.setText(joinDictation(latest.current.text, said, maxChars));
      } catch {
        if (!controller.signal.aborted) setProblem("failed");
      } finally {
        if (request.current === controller) {
          request.current = null;
          setState("idle");
        }
      }
    },
    [maxChars],
  );

  const start = useCallback(async () => {
    if (!canRecord() || recorder.current || request.current) return;
    setProblem(null);
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      setProblem(microphoneProblem((error as { name?: string } | null)?.name));
      return;
    }
    const type = recordingType((t) => MediaRecorder.isTypeSupported(t));
    const r = new MediaRecorder(media, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    const startedAt = Date.now();
    keep.current = true;
    r.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    r.onstop = () => {
      release();
      const clip = new Blob(chunks, { type: r.mimeType || type || "audio/webm" });
      if (!keep.current || Date.now() - startedAt < MIN_CLIP_MS || clip.size === 0) {
        setState("idle");
        return;
      }
      void send(clip);
    };
    stream.current = media;
    recorder.current = r;
    r.start();
    setState("recording");
    timer.current = setTimeout(() => {
      if (recorder.current?.state === "recording") recorder.current.stop();
    }, MAX_RECORDING_SECONDS * 1000);
  }, [release, send]);

  /** Stop recording and transcribe what was said. */
  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }, []);

  /** Drop the recording, or the transcript on its way, without adding text. */
  const cancel = useCallback(() => {
    keep.current = false;
    if (recorder.current?.state === "recording") recorder.current.stop();
    request.current?.abort();
  }, []);

  const toggle = useCallback(() => {
    if (state === "recording") stop();
    else if (state === "idle") void start();
  }, [state, start, stop]);

  // Leaving the page turns the microphone off and drops a clip in flight.
  useEffect(
    () => () => {
      keep.current = false;
      if (recorder.current?.state === "recording") recorder.current.stop();
      request.current?.abort();
      release();
    },
    [release],
  );

  return {
    supported,
    state,
    error: problem ? dictationErrorMessage(problem) : null,
    toggle,
    stop,
    cancel,
  };
}
