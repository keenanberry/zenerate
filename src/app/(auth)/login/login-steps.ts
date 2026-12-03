/**
 * The login page's steps as browser history (ZEN-30). Each step the person
 * moves to is a history entry on the same URL, so the browser's Back from the
 * code step returns to the email step instead of leaving /login, and Forward
 * comes back to the code. The URL is left alone: `?next=` stays as it came.
 */

export type Step = "start" | "code" | "password";

const KEY = "loginStep";

function isStep(value: unknown): value is Step {
  return value === "start" || value === "code" || value === "password";
}

/** The entry for a step, kept beside whatever the router stores there. */
export function stepState(current: unknown, step: Step): Record<string, unknown> {
  const base = current && typeof current === "object" ? (current as Record<string, unknown>) : {};
  return { ...base, [KEY]: step };
}

/**
 * The step a history entry shows. An entry with no step is the page as it
 * loaded. The code step needs the email it was sent to: without one (the
 * page reloaded since) there is nothing to type a code for, so it is the
 * start again.
 */
export function stepFromState(state: unknown, email: string): Step {
  const step = state && typeof state === "object" ? (state as Record<string, unknown>)[KEY] : null;
  if (!isStep(step)) return "start";
  if (step === "code" && !email) return "start";
  return step;
}
