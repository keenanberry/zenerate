import { describe, expect, it } from "vitest";
import { failedRenderOffer } from "./failed-render";

const quota = { remaining: 2, limit: 3, resetsAt: "2027-01-01T00:00:00.000Z" };

describe("failedRenderOffer", () => {
  it("offers the free retry when the server has one", () => {
    const offer = failedRenderOffer("evt-1", quota);
    expect(offer).toMatchObject({ action: "free", eventId: "evt-1" });
    expect(offer.message).toMatch(/retry once for free/);
  });

  it("offers a paid try again, counted against the cap, once the free retry is gone", () => {
    const offer = failedRenderOffer(null, quota);
    expect(offer.action).toBe("paid");
    expect(offer.message).toMatch(/uses one of your renders \(2 of 3 renders left this month\)/);
    expect(offer.message).not.toMatch(/for free/);
  });

  it("says render, not renders, on a cap of one", () => {
    const offer = failedRenderOffer(null, { ...quota, remaining: 1, limit: 1 });
    expect(offer.message).toMatch(/\(1 of 1 render left this month\)/);
  });

  it("hands the cap to the notice, with no action, when no renders are left", () => {
    const offer = failedRenderOffer(null, { ...quota, remaining: 0 });
    expect(offer).toEqual({
      action: "none",
      message: "Something went wrong during processing. The free retry isn't available.",
      cap: { limit: 3, resetsAt: quota.resetsAt },
    });
  });

  it("offers try again to an exempt user whatever remaining says", () => {
    const offer = failedRenderOffer(null, { ...quota, remaining: 0, unlimited: true });
    expect(offer.action).toBe("paid");
  });
});
