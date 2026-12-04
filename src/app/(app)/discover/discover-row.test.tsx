import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/meditation-cover", () => ({ MeditationCover: () => null }));

const { DiscoverRow } = await import("./discover-row");

const meditation = (id: string) =>
  ({ id, title: `T ${id}`, tags: ["sleep"], settings: { duration: 10 }, cover_url: null }) as never;

/** Each card's lines under its title, as text. */
function cardLines(bylines?: Record<string, string>) {
  const html = renderToStaticMarkup(
    <DiscoverRow id="r" title="Popular" description="" meditations={[meditation("m1"), meditation("m2")]} bylines={bylines} />,
  );
  return [...html.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(([, card]) =>
    [...card.matchAll(/<p class="([^"]*)">(.*?)<\/p>/g)]
      .filter(([, cls]) => cls.includes("text-xs"))
      .map(([, cls, text]) => ({ cls, text: text.replace(/<[^>]+>/g, "") })),
  );
}

describe("DiscoverRow byline", () => {
  it("keeps the meta line as it was and puts the author's name on its own truncated line under it", () => {
    const [named, unnamed] = cardLines({ m1: "Ada" });

    expect(named.map((l) => l.text)).toEqual(["Sleep · 10 min", "Ada"]);
    expect(named[1].cls).toContain("truncate");
    expect(named[1].cls).toContain("text-muted-foreground");
    // A card without a byline reserves no line for one.
    expect(unnamed.map((l) => l.text)).toEqual(["Sleep · 10 min"]);
  });

  it("without bylines, every card reads as before", () => {
    expect(cardLines().map((lines) => lines.map((l) => l.text))).toEqual([["Sleep · 10 min"], ["Sleep · 10 min"]]);
  });
});
