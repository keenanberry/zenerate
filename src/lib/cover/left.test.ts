import { describe, expect, it } from "vitest";
import { coversLeftLabel } from "./left";

describe("coversLeftLabel", () => {
  it("says nothing when the count is unknown", () => {
    expect(coversLeftLabel(null)).toBeNull();
  });

  it("counts what is left", () => {
    expect(coversLeftLabel(2)).toBe("You can ask for 2 more covers.");
    expect(coversLeftLabel(1)).toBe("You can ask for 1 more cover.");
  });

  it("says the cover stays when none are left", () => {
    expect(coversLeftLabel(0)).toMatch(/this one stays/);
  });
});
