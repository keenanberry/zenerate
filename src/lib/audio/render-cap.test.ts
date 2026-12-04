import { describe, expect, it } from "vitest";
import {
  isRenderCapResponse,
  MONTHLY_RENDER_CAP_CODE,
  renderCapLines,
  renderCostLine,
  rendersLeftLine,
} from "./render-cap";

describe("renderCapLines", () => {
  const resetsAt = "2027-01-01T00:00:00.000Z";

  it("speaks of one render when the cap is one", () => {
    expect(renderCapLines({ limit: 1, resetsAt }, "en-US")).toEqual({
      used: "You've used this month's audio render.",
      next: "Your script stays saved, and you can make audio again on January 1.",
    });
  });

  it("counts renders when the cap is more than one", () => {
    expect(renderCapLines({ limit: 3, resetsAt }, "en-US").used).toBe(
      "You've used all 3 of this month's audio renders.",
    );
  });

  it("reads the reset day in UTC, where the month turns over", () => {
    // Midnight UTC is still December 31 in the Americas.
    expect(renderCapLines({ limit: 3, resetsAt }, "en-US").next).toMatch(/January 1\.$/);
  });
});

describe("rendersLeftLine", () => {
  it("pluralises by the cap", () => {
    expect(rendersLeftLine({ remaining: 1, limit: 1, unlimited: false })).toBe("1 of 1 render left this month");
    expect(rendersLeftLine({ remaining: 2, limit: 3, unlimited: false })).toBe("2 of 3 renders left this month");
  });

  it("says unlimited for an exempt account", () => {
    expect(rendersLeftLine({ remaining: 0, limit: 3, unlimited: true })).toBe("Unlimited renders");
  });
});

describe("renderCostLine", () => {
  it("names the last render, and counts the rest", () => {
    expect(renderCostLine({ remaining: 1 })).toBe("This uses your last audio render this month.");
    expect(renderCostLine({ remaining: 3 })).toBe("This uses 1 of the 3 audio renders you have left this month.");
  });
});

describe("isRenderCapResponse", () => {
  it("is the cap only on a 429 with its code", () => {
    expect(isRenderCapResponse(429, { code: MONTHLY_RENDER_CAP_CODE })).toBe(true);
    expect(isRenderCapResponse(429, { error: "Monthly limit reached" })).toBe(false);
    expect(isRenderCapResponse(503, { code: MONTHLY_RENDER_CAP_CODE })).toBe(false);
    expect(isRenderCapResponse(429, null)).toBe(false);
  });
});
