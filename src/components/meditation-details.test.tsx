import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {}, refresh: () => {} }) }));
vi.mock("@/components/meditation-menu", () => ({ MeditationMenu: () => null }));

const { MeditationDetails } = await import("./meditation-details");

function metaLine(props: { byline?: string; meta?: string; tags?: string[] }) {
  const html = renderToStaticMarkup(
    <MeditationDetails
      meditationId="m1"
      title="Rain"
      description={null}
      tags={props.tags ?? []}
      meta={props.meta}
      byline={props.byline}
      isPublic={null}
      menu={{ meditationId: "m1", title: "Rain", isSignedIn: false, isOwner: false, chatId: null, hasAudio: true, reportHref: null, isPublic: true, siteUrl: "https://example.com/" }}
    >
      <div />
    </MeditationDetails>,
  );
  const line = html.match(/<p class="text-sm text-muted-foreground tabular-nums">(.*?)<\/p>/);
  return line ? line[1].replace(/<[^>]+>/g, "") : null;
}

describe("MeditationDetails meta line", () => {
  it("leads with the author's name, as bylines do elsewhere", () => {
    expect(metaLine({ byline: "Ada", tags: ["sleep"], meta: "10 min" })).toBe("Ada · Sleep · 10 min");
  });

  it("shows the name alone when there is nothing else", () => {
    expect(metaLine({ byline: "Ada" })).toBe("Ada");
  });

  it("without a byline, reads as before", () => {
    expect(metaLine({ tags: ["sleep"], meta: "10 min" })).toBe("Sleep · 10 min");
  });
});
