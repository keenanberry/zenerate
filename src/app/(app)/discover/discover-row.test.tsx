import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/meditation-cover", () => ({ MeditationCover: () => null }));

const { DiscoverRow } = await import("./discover-row");

const meditation = (id: string) =>
  ({ id, title: `T ${id}`, tags: ["sleep"], settings: { duration: 10 }, cover_url: null }) as never;

describe("DiscoverRow byline", () => {
  it("leads a card's meta line with its author's name; a card without one reads as before", () => {
    const html = renderToStaticMarkup(
      <DiscoverRow id="r" title="Popular" description="" meditations={[meditation("m1"), meditation("m2")]} bylines={{ m1: "Ada" }} />,
    );
    const lines = [...html.matchAll(/<span class="min-w-0 truncate">(.*?)<\/span>/g)].map((m) => m[1]);
    expect(lines).toEqual(["Ada · Sleep · 10 min", "Sleep · 10 min"]);
  });
});
