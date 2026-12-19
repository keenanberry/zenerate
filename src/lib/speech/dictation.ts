/**
 * The decisions behind talking a request into the studio's field (ZEN-45),
 * kept pure so they can be tested without a browser. `useDictation` only
 * feeds them.
 *
 * The browser records a clip (MediaRecorder) and /api/transcribe turns it
 * into text through Vercel's AI Gateway, so it works the same in every
 * browser that can record, Firefox included.
 */

/**
 * The longest clip the recorder keeps, in seconds. A meditation request is a
 * sentence or two; the recorder stops itself here and sends what it has.
 */
export const MAX_RECORDING_SECONDS = 120;

/**
 * The field's text once the clip is transcribed: what was in it, then what
 * was said, joined by one space and cut to the field's limit.
 */
export function joinDictation(base: string, spoken: string, maxChars: number): string {
  const said = spoken.trim();
  if (!said) return base.slice(0, maxChars);
  if (!base.trim()) return said.slice(0, maxChars);
  const gap = /\s$/.test(base) ? "" : " ";
  return (base + gap + said).slice(0, maxChars);
}

/** Why voice input stopped without adding text. */
export type DictationProblem =
  | "not-allowed"
  | "no-microphone"
  | "nothing-heard"
  | "limit"
  | "too-long"
  | "failed";

/** What to tell the person about a problem. */
export function dictationErrorMessage(problem: DictationProblem): string {
  switch (problem) {
    case "not-allowed":
      return "Microphone access is off for this site. Allow it in your browser's settings, or type instead.";
    case "no-microphone":
      return "No microphone was found. Check that one is connected, or type instead.";
    case "nothing-heard":
      return "I didn't catch anything. Try again a little closer to the microphone, or type instead.";
    case "limit":
      return "You've reached today's limit for voice input. You can still type.";
    case "too-long":
      return "That recording was too long. Try a shorter one, or type instead.";
    case "failed":
      return "Voice input didn't go through. Try again in a moment, or type instead.";
  }
}

/** The problem a getUserMedia rejection means, by its DOMException name. */
export function microphoneProblem(errorName: string | undefined): DictationProblem {
  if (errorName === "NotAllowedError" || errorName === "SecurityError") return "not-allowed";
  if (errorName === "NotFoundError" || errorName === "OverconstrainedError") return "no-microphone";
  return "failed";
}

/** The problem an /api/transcribe response means, or null when it carries text. */
export function responseProblem(status: number, code: unknown): DictationProblem | null {
  if (status >= 200 && status < 300) return null;
  if (status === 429 && code === "daily_transcription_limit") return "limit";
  if (status === 413) return "too-long";
  return "failed";
}

/**
 * The recording type to ask MediaRecorder for, from the first one the
 * browser supports, or "" to take its default. Opus is small and the
 * Gateway's models read it; Safari records AAC in MP4.
 */
export function recordingType(isSupported: (type: string) => boolean): string {
  for (const type of ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"]) {
    if (isSupported(type)) return type;
  }
  return "";
}
