import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MeditationCard, type CardMeditation } from "./meditation-card";
import { TrackRow, type TrackRowMeditation } from "./track-row";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/meditation/actions", () => ({ toggleFavorite: async () => {} }));

// Rows and tiles that end nothing in "…" on a phone, as Insight Timer lists
// its tracks: the title up to two lines, the average first on the meta line,
// no date, and the author on a line of their own.

const base: TrackRowMeditation & CardMeditation & { created_at: string } = {
  id: "m1",
  title: "Loving Kindness — Self Compassion for Hard Days",
  tags: ["self-compassion"],
  settings: { duration: 10 } as CardMeditation["settings"],
  status: "completed",
  audio_url: null,
  is_public: true,
  is_favorited: false,
  rating: { average: 4.6, count: 12 },
  cover_url: null,
  created_at: "2026-10-26T12:00:00Z",
};

const row = (byline?: string, m = base) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <TrackRow meditation={m} index={1} showIndex={false} showFavorite={false} showVisibility={false} byline={byline} />
    </TooltipProvider>,
  );

const card = (byline?: string, m = base) =>
  renderToStaticMarkup(
    <TooltipProvider>
      <MeditationCard meditation={m} showFavorite={false} byline={byline} />
    </TooltipProvider>,
  );

describe("TrackRow", () => {
  it("lets the title run to two lines rather than one ending in …", () => {
    const html = row();
    expect(html).toMatch(/class="line-clamp-2[^"]*"[^>]*>Loving Kindness/);
  });

  it("leads the meta line with the average, then the tag and length, and no date", () => {
    const html = row();
    expect(html.indexOf(">4.6<")).toBeLessThan(html.indexOf("Self-compassion · 10 min"));
    expect(html).toContain("</span> · Self-compassion · 10 min<");
    expect(html).not.toContain("Oct 26");
  });

  it("puts the author on a line of their own", () => {
    const html = row("Bob Rivers");
    expect(html).toContain(">Bob Rivers<");
    expect(html).not.toContain("Bob Rivers ·");
  });

  it("without ratings, starts the meta line at the tag", () => {
    expect(row(undefined, { ...base, rating: undefined })).toContain(">Self-compassion · 10 min<");
  });
});

describe("MeditationCard", () => {
  it("lets the meta line wrap, each · staying with the item before it", () => {
    const html = card();
    expect(html).not.toMatch(/class="[^"]*truncate[^"]*"[^>]*>[^<]*Self-compassion/);
    expect(html).toContain(" · Self-compassion · 10 min<");
  });

  it("puts the author on a line of their own", () => {
    const html = card("Bob Rivers");
    expect(html).toContain(">Bob Rivers<");
    expect(html).not.toContain("Bob Rivers ·");
  });
});
