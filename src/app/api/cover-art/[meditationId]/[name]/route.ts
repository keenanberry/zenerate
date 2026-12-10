import { coverMiddle, coverUrl } from "@/lib/cover/url";
import { UUID } from "@/lib/cover/remove";

/**
 * A stored cover as a 512px JPEG, for the lock screen (useMediaSession).
 * iOS's Now Playing draws a WebP as a blank tile; covers are stored as WebP.
 *
 * Reads only from the public covers bucket, at a path built from two UUIDs,
 * so it can fetch nothing else. The covers there are public already. A cover
 * path is random and never rewritten, so the JPEG is cached for a year and
 * converted once per cover at the CDN.
 */
export const runtime = "nodejs";

const EDGE = 512;
const CACHE = "public, max-age=31536000, s-maxage=31536000, immutable";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ meditationId: string; name: string }> },
) {
  const { meditationId, name } = await params;
  const file = name.endsWith(".jpg") ? name.slice(0, -4) : "";
  if (!UUID.test(meditationId) || !UUID.test(file)) return notFound();

  const path = `${meditationId.toLowerCase()}/${file.toLowerCase()}.webp`;
  // The 512px middle size; a cover stored before it existed has only the full image.
  const source = (await fetchImage(coverUrl(coverMiddle(path)))) ?? (await fetchImage(coverUrl(path)));
  if (!source) return notFound();

  try {
    // Loaded here, as in store.ts: a sharp that fails to load fails this request only.
    const { default: sharp } = await import("sharp");
    const jpeg = await sharp(source)
      .resize(EDGE, EDGE, { fit: "cover" })
      .flatten({ background: "#000000" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
    return new Response(new Uint8Array(jpeg), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": CACHE },
    });
  } catch (error) {
    console.error("[cover-art] converting a cover failed", error);
    return new Response(null, { status: 500 });
  }
}

async function fetchImage(url: string | null): Promise<Buffer | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
}

function notFound() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
}
