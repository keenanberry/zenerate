import { describe, expect, it } from "vitest";
import {
  dictationErrorMessage,
  joinDictation,
  microphoneProblem,
  recordingType,
  responseProblem,
} from "./dictation";

describe("joinDictation", () => {
  it("is just the speech when the field was empty", () => {
    expect(joinDictation("", "a calm body scan", 100)).toBe("a calm body scan");
    expect(joinDictation("  ", "a calm body scan", 100)).toBe("a calm body scan");
  });

  it("adds the speech after typed text with one space", () => {
    expect(joinDictation("Sleep story.", "With rain.", 100)).toBe("Sleep story. With rain.");
    expect(joinDictation("Sleep story. ", " With rain.", 100)).toBe("Sleep story. With rain.");
  });

  it("keeps the typed text as it was when nothing was said", () => {
    expect(joinDictation("Sleep story", "", 100)).toBe("Sleep story");
  });

  it("never runs past the field's limit", () => {
    expect(joinDictation("abc", "defgh", 6)).toBe("abc de");
    expect(joinDictation("", "defgh", 3)).toBe("def");
  });
});

describe("microphoneProblem", () => {
  it("tells a refusal from a missing microphone", () => {
    expect(microphoneProblem("NotAllowedError")).toBe("not-allowed");
    expect(microphoneProblem("SecurityError")).toBe("not-allowed");
    expect(microphoneProblem("NotFoundError")).toBe("no-microphone");
    expect(microphoneProblem("AbortError")).toBe("failed");
    expect(microphoneProblem(undefined)).toBe("failed");
  });
});

describe("responseProblem", () => {
  it("is null for a success", () => {
    expect(responseProblem(200, undefined)).toBeNull();
  });

  it("reads the daily cap by its code, not the status alone", () => {
    expect(responseProblem(429, "daily_transcription_limit")).toBe("limit");
    expect(responseProblem(429, undefined)).toBe("failed");
  });

  it("names a recording that was too big", () => {
    expect(responseProblem(413, undefined)).toBe("too-long");
  });

  it("treats anything else as a failure", () => {
    expect(responseProblem(502, undefined)).toBe("failed");
    expect(responseProblem(503, undefined)).toBe("failed");
  });
});

describe("recordingType", () => {
  it("prefers Opus in WebM, then Ogg, then MP4", () => {
    expect(recordingType(() => true)).toBe("audio/webm;codecs=opus");
    expect(recordingType((t) => t.startsWith("audio/ogg"))).toBe("audio/ogg;codecs=opus");
    expect(recordingType((t) => t === "audio/mp4")).toBe("audio/mp4");
  });

  it("leaves the choice to the browser when none is supported", () => {
    expect(recordingType(() => false)).toBe("");
  });
});

describe("dictationErrorMessage", () => {
  it("has a sentence for every problem", () => {
    for (const p of ["not-allowed", "no-microphone", "nothing-heard", "limit", "too-long", "failed"] as const) {
      expect(dictationErrorMessage(p)).toMatch(/\.$/);
    }
  });
});
