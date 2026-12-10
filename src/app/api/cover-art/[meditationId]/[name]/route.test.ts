import sharp from "sharp";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const M = "11111111-1111-4111-8111-111111111111";
const F = "22222222-2222-4222-8222-222222222222";
let webp: Buffer;

beforeAll(async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co");
  webp = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#7a5" } }).webp().toBuffer();
});
afterEach(() => vi.unstubAllGlobals());

const call = (meditationId: string, name: string) =>
  GET(new Request("https://x/api/cover-art"), { params: Promise.resolve({ meditationId, name }) });

describe("GET /api/cover-art/[meditationId]/[name]", () => {
  it("serves the cover's middle size as a cached 512px JPEG", async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array(webp)));
    vi.stubGlobal("fetch", fetchMock);
    const res = await call(M, `${F}.jpg`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(fetchMock).toHaveBeenCalledWith(
      `https://abc.supabase.co/storage/v1/object/public/meditation-covers/${M}/${F}.md.webp`,
      expect.anything(),
    );
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 512, 512]);
  });

  it("falls back to the full image for a cover stored before the middle size", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith(".md.webp") ? new Response(null, { status: 400 }) : new Response(new Uint8Array(webp)),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect((await call(M, `${F}.jpg`)).status).toBe(200);
    expect(fetchMock).toHaveBeenLastCalledWith(
      `https://abc.supabase.co/storage/v1/object/public/meditation-covers/${M}/${F}.webp`,
      expect.anything(),
    );
  });

  it("fetches nothing for a path that is not two UUIDs and a .jpg", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const [m, n] of [["../x", `${F}.jpg`], [M, `${F}.png`], [M, "..%2Fsecret.jpg"], [M, `${F}`]]) {
      expect((await call(m, n)).status).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is a 404 when the cover is gone", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
    expect((await call(M, `${F}.jpg`)).status).toBe(404);
  });
});
