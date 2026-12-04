import { describe, it, expect, vi } from "vitest";
import { isLimitReached, LimitReached, STREAM_FAILURE_TEXT, streamErrorText } from "./stream-errors";

describe("streamErrorText", () => {
  it("passes a cap a tool reached through, without reporting it", () => {
    const report = vi.fn();
    const text = streamErrorText(new LimitReached("Today's covers are made."), report);
    expect(text).toBe("Today's covers are made.");
    expect(report).not.toHaveBeenCalled();
  });

  it("reports a real failure and replaces its text", () => {
    const report = vi.fn();
    const failure = new Error("connect ECONNREFUSED 10.0.0.1:443");
    expect(streamErrorText(failure, report)).toBe(STREAM_FAILURE_TEXT);
    expect(report).toHaveBeenCalledWith(failure);
  });

  it("reports a thrown non-Error", () => {
    const report = vi.fn();
    expect(streamErrorText("boom", report)).toBe(STREAM_FAILURE_TEXT);
    expect(report).toHaveBeenCalledWith("boom");
  });

  it("does not take an error's wording as a cap", () => {
    // Told apart by type, never by matching the sentence.
    const report = vi.fn();
    streamErrorText(new Error("This account has made today's covers"), report);
    expect(report).toHaveBeenCalled();
  });
});

describe("isLimitReached", () => {
  it("is true only for LimitReached", () => {
    expect(isLimitReached(new LimitReached("x"))).toBe(true);
    expect(isLimitReached(new Error("x"))).toBe(false);
    expect(isLimitReached({ limitReached: true })).toBe(false);
    expect(isLimitReached(null)).toBe(false);
  });
});
