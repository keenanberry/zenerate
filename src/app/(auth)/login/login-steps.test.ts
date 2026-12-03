import { describe, expect, it } from "vitest";
import { stepFromState, stepState } from "./login-steps";

describe("login steps in history", () => {
  it("adds the step to the entry and keeps what the router stored there", () => {
    expect(stepState({ __NA: true }, "code")).toEqual({ __NA: true, loginStep: "code" });
    expect(stepState(null, "password")).toEqual({ loginStep: "password" });
  });

  it("shows the start for the entry the page loaded with (Back from the code step)", () => {
    expect(stepFromState(null, "ada@example.com")).toBe("start");
    expect(stepFromState({ __NA: true }, "ada@example.com")).toBe("start");
    expect(stepFromState(stepState({}, "start"), "ada@example.com")).toBe("start");
  });

  it("returns to the code step on Forward, with the email it was sent to", () => {
    expect(stepFromState(stepState({}, "code"), "ada@example.com")).toBe("code");
    expect(stepFromState(stepState({}, "password"), "")).toBe("password");
  });

  it("never shows a code step with no email to have sent it to", () => {
    expect(stepFromState(stepState({}, "code"), "")).toBe("start");
  });

  it("ignores a step it does not know", () => {
    expect(stepFromState({ loginStep: "elsewhere" }, "ada@example.com")).toBe("start");
  });
});
