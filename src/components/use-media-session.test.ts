import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MEDIA_ARTWORK,
  SEEK_OFFSET_SECONDS,
  bindMediaSession,
  clampTime,
  mediaMetadataInit,
  positionStateFor,
} from "./use-media-session";

describe("clampTime", () => {
  it("keeps a time inside the range", () => {
    expect(clampTime(42, 600)).toBe(42);
  });

  it("clamps below zero and past the end", () => {
    expect(clampTime(-10, 600)).toBe(0);
    expect(clampTime(615, 600)).toBe(600);
  });

  it("only floors at zero while the duration is unknown", () => {
    expect(clampTime(615, NaN)).toBe(615);
    expect(clampTime(-1, Infinity)).toBe(0);
  });
});

describe("positionStateFor", () => {
  it("is null until the duration is known", () => {
    expect(
      positionStateFor({ duration: NaN, currentTime: 0, playbackRate: 1 }),
    ).toBeNull();
    expect(
      positionStateFor({ duration: Infinity, currentTime: 0, playbackRate: 1 }),
    ).toBeNull();
    expect(
      positionStateFor({ duration: 0, currentTime: 0, playbackRate: 1 }),
    ).toBeNull();
  });

  it("never reports a position past the end", () => {
    expect(
      positionStateFor({ duration: 300, currentTime: 300.2, playbackRate: 1 }),
    ).toEqual({ duration: 300, position: 300, playbackRate: 1 });
  });

  it("never reports a zero rate, which setPositionState rejects", () => {
    expect(
      positionStateFor({ duration: 300, currentTime: 10, playbackRate: 0 }),
    ).toEqual({ duration: 300, position: 10, playbackRate: 1 });
  });
});

describe("mediaMetadataInit", () => {
  it("carries the title, the app name and both icon sizes", () => {
    expect(mediaMetadataInit("Body Scan")).toEqual({
      title: "Body Scan",
      artist: "Zenerate",
      artwork: MEDIA_ARTWORK,
    });
    expect(MEDIA_ARTWORK.map((a) => a.src)).toEqual([
      "/icon-192.png",
      "/icon-512.png",
    ]);
  });

  it("shows the meditation's generated cover instead, as the JPEG the lock screen can draw", () => {
    const m = "11111111-1111-4111-8111-111111111111";
    const f = "22222222-2222-4222-8222-222222222222";
    const cover = `https://abc.supabase.co/storage/v1/object/public/meditation-covers/${m}/${f}.webp`;
    expect(mediaMetadataInit("Body Scan", cover)).toEqual({
      title: "Body Scan",
      artist: "Zenerate",
      artwork: [{ src: `/api/cover-art/${m}/${f}.jpg`, sizes: "512x512", type: "image/jpeg" }],
    });
    expect(mediaMetadataInit("Body Scan", null).artwork).toEqual(MEDIA_ARTWORK);
  });

  it("falls back to the icon for a cover URL it does not recognise", () => {
    expect(mediaMetadataInit("Body Scan", "https://example.com/x.webp").artwork).toEqual(MEDIA_ARTWORK);
  });
});
