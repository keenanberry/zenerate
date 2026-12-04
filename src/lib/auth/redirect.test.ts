import { describe, expect, it } from "vitest";
import { resetPasswordRedirectUrl, safeNextPath } from "./redirect";

describe("resetPasswordRedirectUrl", () => {
  it("routes the email link through the callback to the reset page", () => {
    expect(resetPasswordRedirectUrl("http://127.0.0.1:3000")).toBe(
      "http://127.0.0.1:3000/auth/callback?next=%2Freset-password"
    );
  });
});

describe("safeNextPath", () => {
  it("keeps a same-origin path", () => {
    expect(safeNextPath("/reset-password", "/library")).toBe("/reset-password");
  });

  it("falls back when next is missing", () => {
    expect(safeNextPath(null, "/library")).toBe("/library");
  });

  it("keeps a path with its query", () => {
    expect(safeNextPath("/meditation/abc?bookmark=abc", "/library")).toBe(
      "/meditation/abc?bookmark=abc",
    );
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "library",
    "javascript:alert(1)",
    "//evil.example/meditation/abc",
    "/\t/evil.example",
    "/\n/evil.example",
  ])(
    "rejects %s",
    (next) => {
      expect(safeNextPath(next, "/library")).toBe("/library");
    }
  );
});
