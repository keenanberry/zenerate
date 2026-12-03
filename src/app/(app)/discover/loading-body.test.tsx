import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const search = vi.hoisted(() => ({ current: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => search.current }));

const { DiscoverLoadingBody } = await import("./loading-body");

function body(query: string) {
  search.current = new URLSearchParams(query);
  return renderToStaticMarkup(
    <DiscoverLoadingBody browse={<p>browse</p>} results={<p>results</p>} />,
  );
}

describe("Discover's loading body", () => {
  it("pulses the categories and shelves for plain Discover", () => {
    expect(body("")).toBe("<p>browse</p>");
  });

  it("pulses results when the link carries a filter, as the page will show", () => {
    expect(body("tag=progressive-relaxation")).toBe("<p>results</p>");
    expect(body("q=sleep")).toBe("<p>results</p>");
  });

  it("ignores a filter the page would drop", () => {
    expect(body("tag=not-a-tag&q=%20")).toBe("<p>browse</p>");
  });
});
