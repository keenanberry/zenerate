import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import StudioLoading from "@/app/(app)/(authed)/create/[chatId]/loading";
import { LoadingStatus, Skeleton, SkeletonText } from "./skeleton";

describe("Skeleton", () => {
  it("is hidden from screen readers and pulses only under motion-safe", () => {
    const html = renderToStaticMarkup(<Skeleton className="h-4" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("motion-safe:animate-pulse");
    expect(html).not.toMatch(/(^|\s|")animate-pulse/);
  });

  it("steps up to the field fill on a card in dark", () => {
    expect(renderToStaticMarkup(<Skeleton onCard />)).toContain("dark:bg-input");
    expect(renderToStaticMarkup(<SkeletonText onCard line="h-6" className="h-4" />)).toContain(
      "dark:bg-input",
    );
  });

  it("gives a loading state one status for screen readers", () => {
    expect(renderToStaticMarkup(<LoadingStatus />)).toBe(
      '<p role="status" class="sr-only">Loading</p>',
    );
  });
});

describe("the studio's loading state", () => {
  it("carries the data-studio marker that pins the shell, and a composer that takes no focus", () => {
    const html = renderToStaticMarkup(<StudioLoading />);
    expect(html).toContain("data-studio");
    expect(html).toMatch(/<textarea[^>]*readOnly=""[^>]*tabindex="-1"|<textarea[^>]*tabindex="-1"[^>]*readOnly=""/i);
  });
});
