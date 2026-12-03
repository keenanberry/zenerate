import * as Sentry from "@sentry/nextjs";

/**
 * A tool refusing because a cap was reached (today's covers, a meditation's
 * covers). It is an expected outcome, not a failure: the message is the
 * agent's to relay, and it is neither logged nor reported as an error.
 * Throw a plain Error for anything that actually went wrong.
 */
export class LimitReached extends Error {
  readonly limitReached = true;

  constructor(message: string) {
    super(message);
    this.name = "LimitReached";
  }
}

export function isLimitReached(error: unknown): error is LimitReached {
  return error instanceof Error && (error as { limitReached?: unknown }).limitReached === true;
}

/** What the chat shows, and saves, in place of a real failure's own text. */
export const STREAM_FAILURE_TEXT = "Something went wrong on our side. Try sending that again.";

function reportStreamError(error: unknown) {
  console.error("[chat] stream error", error);
  Sentry.captureException(error, { tags: { area: "chat" } });
}

/**
 * The text a stream error or a failed tool call carries to the client and
 * into the saved chat. The AI SDK sends both through one `onError`, so a
 * cap a tool reached comes through here too: it keeps its own sentence and
 * is not reported. Anything else is reported and replaced with a calm line.
 */
export function streamErrorText(error: unknown, report: (error: unknown) => void = reportStreamError): string {
  if (isLimitReached(error)) return error.message;
  report(error);
  return STREAM_FAILURE_TEXT;
}
