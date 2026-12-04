import { rendersLeftLine } from "@/lib/audio/render-cap";

/**
 * What a failed render offers next, from the server's answer alone: the free
 * retry when one is available (one per original failure, never after a free
 * retry), else a paid "Try again" counted against the monthly cap, else the
 * cap, shown as the neutral RenderCapNotice (`cap`). The studio's audio card
 * and the meditation page both render from this, so they say the same thing
 * in-session and after a reload.
 */
export type FailedRenderQuota = {
  remaining: number;
  limit: number;
  resetsAt: string;
  unlimited?: boolean;
};

export type FailedRenderOffer =
  | { action: "free"; message: string; eventId: string }
  | { action: "paid"; message: string }
  | { action: "none"; message: string; cap: { limit: number; resetsAt: string } };

const FAILED = "Something went wrong during processing.";

export function failedRenderOffer(
  freeRetryEventId: string | null,
  quota: FailedRenderQuota,
): FailedRenderOffer {
  if (freeRetryEventId) {
    return {
      action: "free",
      eventId: freeRetryEventId,
      message: `${FAILED} You can retry once for free. It won't count against your monthly renders.`,
    };
  }
  if (quota.unlimited) {
    return { action: "paid", message: `${FAILED} You can try again.` };
  }
  if (quota.remaining > 0) {
    return {
      action: "paid",
      message: `${FAILED} The free retry isn't available, so trying again uses one of your renders (${rendersLeftLine({ ...quota, unlimited: false })}).`,
    };
  }
  return {
    action: "none",
    message: `${FAILED} The free retry isn't available.`,
    cap: { limit: quota.limit, resetsAt: quota.resetsAt },
  };
}
