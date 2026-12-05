import { AVATAR_TYPES } from "./avatar";
import { OFFLINE, type SaveResult } from "./form";
import type { Profile } from "./profile";
import { AvatarError } from "./resize-avatar";

/**
 * Changing and removing the profile photo on /account. The browser prepares
 * the photo (a 512px square, re-encoded so no metadata survives) and hands it
 * to /api/profile/avatar, which checks it, stores it, points the profile at
 * it and deletes the photo it replaced, all on the server: the browser holds
 * no write access to the bucket. A refusal's message (a photo that can't be
 * used, the daily cap, a check that could not run) comes from the route and
 * is shown as it is.
 */

export interface AvatarDeps {
  /** POST /api/profile/avatar with the prepared photo (`uploadAvatar`). */
  upload(photo: Blob): Promise<SaveResult>;
  /** DELETE /api/profile/avatar (`deleteAvatar`). */
  remove(): Promise<SaveResult>;
  /** The browser image step (`resizeAvatar`). */
  resize(file: File): Promise<Blob>;
}

const PHOTO_NOT_PREPARED = "Couldn't prepare that photo. Try another.";

/** Resize, then send it to the server, which checks and saves it. */
export async function changeAvatar(file: File, deps: AvatarDeps): Promise<SaveResult> {
  let blob: Blob;
  try {
    blob = await deps.resize(file);
  } catch (error) {
    if (error instanceof AvatarError) return { ok: false, error: error.message };
    console.error("Could not prepare the profile photo:", error);
    return { ok: false, error: PHOTO_NOT_PREPARED };
  }
  if (!(blob.type in AVATAR_TYPES)) return { ok: false, error: PHOTO_NOT_PREPARED };
  return deps.upload(blob);
}

/** Clear the profile's photo; the server deletes the file. */
export async function removeAvatar(deps: AvatarDeps): Promise<SaveResult> {
  return deps.remove();
}

async function send(
  init: RequestInit,
  fallback: string,
  fetchImpl: typeof fetch,
): Promise<SaveResult> {
  let res: Response;
  try {
    res = await fetchImpl("/api/profile/avatar", init);
  } catch {
    return { ok: false, error: OFFLINE };
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = data && typeof data.error === "string" ? data.error : fallback;
    return { ok: false, error };
  }
  // A 200 that isn't the stored row (a proxy's HTML page, say) is not a save.
  if (!data || typeof data !== "object" || typeof data.is_public !== "boolean") {
    return { ok: false, error: fallback };
  }
  return { ok: true, profile: data as Profile };
}

/** POST the prepared photo as the raw body, typed by its Content-Type. */
export function uploadAvatar(photo: Blob, fetchImpl: typeof fetch = fetch): Promise<SaveResult> {
  return send(
    { method: "POST", headers: { "Content-Type": photo.type }, body: photo },
    "Couldn't save that photo. Try again in a moment.",
    fetchImpl,
  );
}

export function deleteAvatar(fetchImpl: typeof fetch = fetch): Promise<SaveResult> {
  return send({ method: "DELETE" }, "Couldn't remove the photo. Try again in a moment.", fetchImpl);
}
