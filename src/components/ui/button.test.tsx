// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, useState } from "react";
import { cleanup, render, translate } from "@/test/dom";
import { Button } from "./button";

afterEach(cleanup);

let setBusy: (busy: boolean) => void;

async function crossOver(label: (busy: boolean) => React.ReactNode) {
  function Harness() {
    const [busy, set] = useState(false);
    setBusy = set;
    return <Button>{label(busy)}</Button>;
  }
  const page = await render(<Harness />);
  const el = page.querySelector("button")!;
  translate(page);
  await act(async () => setBusy(true));
  const during = el.textContent;
  translate(page);
  await act(async () => setBusy(false));
  return { during, after: el.textContent };
}

describe("Button on a page the browser has translated", () => {
  it("adds and removes a spinner before its label", async () => {
    const { during, after } = await crossOver((busy) => (
      <>
        {busy && <svg />}
        {busy ? "Signing in…" : "Continue"}
      </>
    ));
    expect(during).toBe("Signing in…");
    expect(after).toBe("Continue");
  });

  it("swaps a plain label for an icon and label", async () => {
    const { during, after } = await crossOver((busy) =>
      busy ? (
        <>
          <svg />
          Starting…
        </>
      ) : (
        "Make audio"
      ),
    );
    expect(during).toBe("Starting…");
    expect(after).toBe("Make audio");
  });
});

describe("Button labels", () => {
  it("keeps text made of several pieces as one item", async () => {
    const count = 3;
    const page = await render(<Button>Load {count} more</Button>);
    expect(page.querySelectorAll("button > span")).toHaveLength(1);
    expect(page.querySelector("button")!.textContent).toBe("Load 3 more");
  });

  it("leaves an asChild link as it is", async () => {
    const page = await render(
      <Button asChild>
        <a href="/x">Go</a>
      </Button>,
    );
    expect(page.innerHTML).toMatch(/<a [^>]*>Go<\/a>/);
  });
});
