/**
 * Profile photos (docs/superpowers/specs/2026-11-21-avatar-upload-design.md).
 * The browser centre-crops a picked photo to one 512px WebP square (JPEG on
 * Safari, which cannot encode WebP) and sends it to POST /api/profile/avatar,
 * which checks it (moderation.ts) and writes it with the service role to the
 * public `avatars` bucket at `<user id>/<random>.webp` (or `.jpg`). Signed-in
 * users hold no storage policy on the bucket (20261205000000). Pure helpers
 * here; the canvas step is resize-avatar.ts.
 */

export const AVATAR_BUCKET = "avatars";

/** The stored square's side in pixels. Every display is a circle over it. */
export const AVATAR_SIZE = 512;

/** Refused before decoding: a phone photo is a few MB, not tens. */
export const AVATAR_MAX_INPUT_BYTES = 15 * 1024 * 1024;

/**
 * Refused after decoding: the byte cap does not bound pixels (a small PNG can
 * be enormous), and drawing a huge bitmap can exhaust a phone's memory. Set
 * above a 48 MP iPhone photo (8064 × 6048), which must still work.
 */
export const AVATAR_MAX_PIXELS = 50_000_000;

/** The bucket's own file_size_limit; an encode over it is retried smaller, then refused. */
export const AVATAR_MAX_OUTPUT_BYTES = 1024 * 1024;

/** The largest centred square of a width × height image, in whole source pixels. */
export function centreSquare(width: number, height: number): { sx: number; sy: number; size: number } {
  const size = Math.min(width, height);
  return { sx: Math.floor((width - size) / 2), sy: Math.floor((height - size) / 2), size };
}

/** What the bucket accepts, and the extension each is stored under. */
export const AVATAR_TYPES = { "image/webp": "webp", "image/jpeg": "jpg" } as const;
export type AvatarType = keyof typeof AVATAR_TYPES;

/**
 * The photo's type from its first bytes, or null when it is neither format.
 * The route trusts this, not the Content-Type a client sends: JPEG starts
 * FF D8 FF; WebP is a RIFF container whose form type (bytes 8-11) is WEBP.
 */
export function sniffAvatarType(bytes: Uint8Array): AvatarType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

/** Where a new photo goes: the user's folder and a fresh name, never reused. */
export function avatarPath(userId: string, random: string, type: AvatarType = "image/webp"): string {
  return `${userId}/${random}.${AVATAR_TYPES[type]}`;
}

/** The prefix of every public URL in the bucket, from the Supabase project URL. */
export function avatarPublicBase(supabaseUrl: string): string {
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${AVATAR_BUCKET}/`;
}

/**
 * The object path of `url` when it is a public URL in the avatars bucket,
 * directly in this user's folder; otherwise null. Only such a path is ever
 * deleted, so an external URL (an avatar from before uploads) or anything
 * outside the user's folder is left alone, even by the service role.
 */
export function ownAvatarPath(url: string | null, userId: string, bucketPublicBase: string): string | null {
  if (!url || !userId) return null;
  const base = bucketPublicBase.endsWith("/") ? bucketPublicBase : `${bucketPublicBase}/`;
  if (!url.startsWith(base)) return null;
  const path = url.slice(base.length);
  const prefix = `${userId}/`;
  if (!path.startsWith(prefix)) return null;
  const name = path.slice(prefix.length);
  if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name) || name.includes("..")) return null;
  return path;
}
