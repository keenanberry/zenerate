import { describe, expect, it } from "vitest";
import { dictationErrorMessage, joinDictation, transcriptOf, type SpokenResult } from "./dictation";

function result(transcript: string, isFinal = true): SpokenResult {
  return { isFinal, length: 1, 0: { transcript } };
}

describe("transcriptOf", () => {
  it("joins every result's best guess, final and interim", () => {
    expect(transcriptOf([result("a calm"), result(" body scan", false)])).toBe("a calm body scan");
  });

  it("collapses the recognizer's spacing", () => {
    expect(transcriptOf([result(" ten minutes "), result("  before bed")])).toBe("ten minutes before bed");
  });

  it("is empty when nothing was heard", () => {
    expect(transcriptOf([])).toBe("");
  });
});

describe("joinDictation", () => {
  it("is just the speech when the field was empty", () => {
    expect(joinDictation("", "a calm body scan", 100)).toBe("a calm body scan");
    expect(joinDictation("  ", "a calm body scan", 100)).toBe("a calm body scan");
  });

  it("adds the speech after typed text with one space", () => {
    expect(joinDictation("Sleep story.", "with rain", 100)).toBe("Sleep story. with rain");
    expect(joinDictation("Sleep story. ", "with rain", 100)).toBe("Sleep story. with rain");
  });

  it("keeps the typed text as it was while nothing is said", () => {
    expect(joinDictation("Sleep story", "", 100)).toBe("Sleep story");
  });

  it("never runs past the field's limit", () => {
    expect(joinDictation("abc", "defgh", 6)).toBe("abc de");
    expect(joinDictation("", "defgh", 3)).toBe("def");
  });
});

describe("dictationErrorMessage", () => {
  it("says nothing when the person stopped or stayed quiet", () => {
    expect(dictationErrorMessage("aborted")).toBeNull();
    expect(dictationErrorMessage("no-speech")).toBeNull();
  });

  it("explains a blocked microphone", () => {
    expect(dictationErrorMessage("not-allowed")).toMatch(/Microphone access is off/);
    expect(dictationErrorMessage("service-not-allowed")).toMatch(/Microphone access is off/);
  });

  it("has a fallback for anything else", () => {
    expect(dictationErrorMessage("something-new")).toMatch(/Voice input stopped/);
  });
});
