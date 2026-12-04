/**
 * The monthly render cap as the meditation page and the studio's audio card
 * show it. Reaching the cap is an expected outcome, so it reads as a notice
 * that says when more open up, never as an error. Both surfaces call the
 * action "Make audio" (the studio's wording) and the unit a "render".
 */

/** The `code` of /api/audio/generate's 429 at the monthly cap. */
export const MONTHLY_RENDER_CAP_CODE = "monthly_render_cap";

/** Whether a failed POST /api/audio/generate was the monthly cap, by status and code. */
export function isRenderCapResponse(status: number, body: { code?: unknown; [key: string]: unknown } | null | undefined): boolean {
  return status === 429 && body?.code === MONTHLY_RENDER_CAP_CODE;
}

function renders(n: number) {
  return n === 1 ? "render" : "renders";
}

/** "January 1": the cap resets on the first of the month, UTC. */
export function resetDateLabel(resetsAt: string, locale?: string): string {
  return new Date(resetsAt).toLocaleDateString(locale, { month: "long", day: "numeric", timeZone: "UTC" });
}

/** The cap reached: what was used, and when audio can be made again. */
export function renderCapLines(
  { limit, resetsAt }: { limit: number; resetsAt: string },
  locale?: string,
): { used: string; next: string } {
  return {
    used:
      limit === 1
        ? "You've used this month's audio render."
        : `You've used all ${limit} of this month's audio renders.`,
    next: `Your script stays saved, and you can make audio again on ${resetDateLabel(resetsAt, locale)}.`,
  };
}

/** "2 of 3 renders left this month", under the Make audio button. */
export function rendersLeftLine(quota: { remaining: number; limit: number; unlimited: boolean }): string {
  if (quota.unlimited) return "Unlimited renders";
  return `${quota.remaining} of ${quota.limit} ${renders(quota.limit)} left this month`;
}

/** What one more render costs, on the meditation page's panel. */
export function renderCostLine(quota: { remaining: number; unlimited?: boolean }): string {
  if (quota.unlimited) return "Your account has unlimited audio renders.";
  if (quota.remaining === 1) return "This uses your last audio render this month.";
  return `This uses 1 of the ${quota.remaining} audio renders you have left this month.`;
}
