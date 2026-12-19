/**
 * The decisions behind talking a request into the studio's field, kept pure
 * so they can be tested without a browser. `useDictation` only feeds them.
 *
 * Speech goes through the browser's own recognizer (the Web Speech API), so
 * nothing new runs on our side. Chrome, Edge and Safari (desktop and iOS)
 * have it; Firefox does not, and there the microphone button is not shown.
 */

/** One recognition result as the Web Speech API lists it: its best guess first. */
export interface SpokenResult {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: { readonly transcript: string };
}

/**
 * Everything heard so far in one listening session, final and interim. A
 * continuous session lists every result from its start, so the whole list
 * is the transcript; the interim tail is replaced as recognition settles.
 */
export function transcriptOf(results: ArrayLike<SpokenResult>): string {
  let text = "";
  for (let i = 0; i < results.length; i++) {
    const best = results[i]?.[0]?.transcript ?? "";
    text += best;
  }
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The field's text while dictating: what was there when listening started,
 * then what has been said, joined by one space and cut to the field's limit.
 */
export function joinDictation(base: string, spoken: string, maxChars: number): string {
  const said = spoken.trim();
  if (!said) return base.slice(0, maxChars);
  if (!base.trim()) return said.slice(0, maxChars);
  const gap = /\s$/.test(base) ? "" : " ";
  return (base + gap + said).slice(0, maxChars);
}

/** Recognition error codes, as SpeechRecognitionErrorEvent.error names them. */
export type DictationErrorCode =
  | "aborted"
  | "audio-capture"
  | "bad-grammar"
  | "language-not-supported"
  | "network"
  | "no-speech"
  | "not-allowed"
  | "service-not-allowed"
  | (string & {});

/**
 * What to tell the person when recognition stops on an error, or null when
 * the stop needs no word: they stopped it, or simply said nothing.
 */
export function dictationErrorMessage(code: DictationErrorCode): string | null {
  switch (code) {
    case "aborted":
    case "no-speech":
      return null;
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access is off for this site. Allow it in your browser's settings, or type instead.";
    case "audio-capture":
      return "No microphone was found. Check that one is connected, or type instead.";
    case "network":
      return "Voice input needs a connection. Try again in a moment, or type instead.";
    default:
      return "Voice input stopped. Try again, or type instead.";
  }
}
