import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DraftChipCover } from "./chat";
import type { CoverState, Details } from "./drafts";
import { CanvasCover } from "./script-canvas";
import { StudioProvider, type StudioContextValue } from "./studio-context";

const details: Details = { title: "Evening wind-down", tags: ["sleep"] };
const URL = "https://x.supabase.co/storage/v1/object/public/meditation-covers/m1/c1.webp";
const expected: CoverState = { url: null, status: "expected", making: false };
const fallback: CoverState = { url: null, status: "fallback", making: false };
const photo: CoverState = { url: URL, status: "photo", making: false };

const studio = (cover: CoverState, coversLeft: number | null = null): StudioContextValue => ({
  chatId: "c1",
  meditationId: "m1",
  cover,
  details,
  coversLeft,
  composeMessage: () => {},
  openCanvas: () => {},
  addToolOutput: (async () => {}) as unknown as StudioContextValue["addToolOutput"],
  status: "ready",
  renderStatus: null,
  reportRenderStatus: () => {},
});
const canvas = (cover: CoverState) =>
  renderToStaticMarkup(
    <StudioProvider value={studio(cover)}>
      <CanvasCover meditationId="m1" details={details} cover={cover} />
    </StudioProvider>,
  );
const chip = (cover: CoverState, writing = false) =>
  renderToStaticMarkup(
    <DraftChipCover id="m1" details={details} title="Draft 1" cover={cover} hasMeditation writing={writing} />,
  );

describe("the studio's cover while one is on its way", () => {
  it("draws a quiet tile and a spinner on the canvas, with no designed cover behind it", () => {
    const html = canvas(expected);
    expect(html).toContain('data-cover="expected"');
    expect(html).toContain("bg-muted");
    expect(html).toContain("animate-spin");
    expect(html).not.toContain("data-motif");
    expect(html).toContain("Making a cover");
  });

  it("draws the same tile in the chat's draft chip", () => {
    const html = chip(expected, true);
    expect(html).toContain('data-cover="expected"');
    expect(html).toContain("animate-spin");
    expect(html).not.toContain("data-motif");
  });

  it("draws the designed cover once none is coming", () => {
    for (const html of [canvas(fallback), chip(fallback)]) {
      expect(html).toContain("data-motif");
      expect(html).not.toContain('data-cover="expected"');
      expect(html).not.toContain("animate-spin");
    }
    expect(canvas(fallback)).not.toContain("Making a cover");
  });

  it("draws the photo, and a scrim over it while a new one is made", () => {
    const html = canvas(photo);
    expect(html).toContain(`.thumb.webp`);
    expect(html).not.toContain("data-motif");
    expect(html).not.toContain("animate-spin");
    const making = canvas({ ...photo, making: true });
    expect(making).toContain("bg-muted/70");
    expect(making).toContain("Making a cover");
    expect(chip(photo)).toContain(".thumb.webp");
  });
});

describe("opening the studio's cover large", () => {
  it("makes a finished photo a button that opens it", () => {
    const html = canvas(photo);
    expect(html).toContain('aria-label="View the cover larger"');
    expect(html).toContain('aria-haspopup="dialog"');
  });

  it("does not offer it while a new cover is on its way, or for the designed cover", () => {
    expect(canvas({ ...photo, making: true })).not.toContain("View the cover larger");
    expect(canvas(expected)).not.toContain("View the cover larger");
    expect(canvas(fallback)).not.toContain("View the cover larger");
  });
});
