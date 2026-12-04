import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DISCOVER_CATEGORIES } from "@/lib/meditation/tags";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const { default: DiscoverLoading } = await import("./loading");

describe("Discover's loading state", () => {
  const html = renderToStaticMarkup(<DiscoverLoading />);

  it("draws every category tile with its label", () => {
    for (const { label } of DISCOVER_CATEGORIES) {
      expect(html).toContain(`>${label.replace(/&/g, "&amp;")}</span>`);
    }
  });

  // The page replaces this whole tree, so a photo drawn here would be a
  // second <img> a phone decodes and paints again: the tiles flashed (ZEN-37).
  it("draws no category photo, so the page draws each one once", () => {
    expect(html).not.toContain("/discover/categories/");
  });
});
