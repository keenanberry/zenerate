import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createServiceClient } from "@/lib/supabase/service-role";
import { PROFILE_COLUMNS } from "@/lib/profile/profile";
import {
  AVATAR_BUCKET,
  AVATAR_MAX_OUTPUT_BYTES,
  AVATAR_TYPES,
  avatarPath,
  avatarPublicBase,
  ownAvatarPath,
  sniffAvatarType,
  type AvatarType,
} from "@/lib/profile/avatar";
import { gatewayCredential, getDailyAvatarUploadLimit, moderateImage } from "@/lib/profile/moderation";

/**
 * The signed-in user's profile photo (tasks/post-ship/image-moderation.md).
 *
 * POST takes the photo the browser has already cropped and re-encoded
 * (resize-avatar.ts) as the raw request body, with its type as Content-Type.
 * In order: sign-in, size (the bucket's 1 MB), type (the bytes must be the
 * WebP or JPEG the header claims), the daily upload cap, the moderation
 * check, and only then a service-role write into the caller's own folder, the
 * new avatar_url, and the delete of the photo it replaced. Nothing unchecked
 * is ever stored: when the check cannot run, the upload is refused.
 *
 * DELETE clears avatar_url and deletes the photo.
 *
 * Signed-in users hold no storage policy on the bucket and no grant on
 * avatar_url (20261205000000, 20261204000000), so this route is the only way
 * either changes. Every service-role call is scoped to the caller's id.
 */

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

const PHOTO_REJECTED = "This photo can't be used. Please choose another.";
const PHOTO_UNCHECKED = "Couldn't check your photo. Please try again.";
const PHOTO_PAUSED = "Photo uploads are paused for now. Please try again later.";
const PHOTO_DAILY_CAP = "You've changed your photo a lot today. Try again tomorrow.";
const PHOTO_NOT_SAVED = "Couldn't save that photo. Try again in a moment.";
const PHOTO_WRONG_TYPE = "That photo isn't a WebP or JPEG image. Choose another.";
const PHOTO_TOO_LARGE = "That photo is over 1 MB. Choose another.";

// The path is never reused, so a browser may keep the file for a year.
const CACHE_CONTROL = "31536000";

/** The body, or null when it runs past `max` bytes (read no further than that). */
async function readCapped(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function signedInUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

function publicBase() {
  return avatarPublicBase(process.env.NEXT_PUBLIC_SUPABASE_URL!);
}

export async function POST(request: Request) {
  const user = await signedInUser();
  if (!user) return json({ error: "Sign in to change your photo" }, 401);

  const declared = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!(declared in AVATAR_TYPES)) return json({ error: PHOTO_WRONG_TYPE }, 415);
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > AVATAR_MAX_OUTPUT_BYTES) {
    return json({ error: PHOTO_TOO_LARGE }, 413);
  }

  const bytes = await readCapped(request, AVATAR_MAX_OUTPUT_BYTES);
  if (!bytes) return json({ error: PHOTO_TOO_LARGE }, 413);
  if (bytes.byteLength === 0) return json({ error: "No photo was sent" }, 400);
  const type = sniffAvatarType(bytes);
  if (type !== declared) return json({ error: PHOTO_WRONG_TYPE }, 415);

  // Without a credential the check cannot run. Production refuses rather
  // than store an unchecked photo; elsewhere (local dev, with no Gateway
  // token pulled) the check is skipped so the page still works.
  const credential = await gatewayCredential();
  if (!credential) {
    if (process.env.VERCEL_ENV === "production") {
      console.error("Profile photo upload refused: no AI Gateway credential for the moderation check");
      return json({ error: PHOTO_PAUSED }, 503);
    }
    console.warn("Profile photo moderation skipped: no AI Gateway credential (not production)");
  }

  const service = createServiceClient();

  const { error: capError } = await service.rpc("reserve_avatar_upload", {
    p_user_id: user.id,
    p_daily_cap: getDailyAvatarUploadLimit(),
  });
  if (capError) {
    if (capError.message?.trim() === "avatar_upload_cap_reached") {
      return json({ error: PHOTO_DAILY_CAP }, 429);
    }
    console.error("Could not reserve a profile photo upload:", capError);
    return json({ error: PHOTO_NOT_SAVED }, 500);
  }

  if (credential) {
    const check = await moderateImage(bytes, type, credential);
    if (check.outcome === "error") {
      console.error("Profile photo moderation failed:", { userId: user.id, detail: check.detail });
      return json({ error: PHOTO_UNCHECKED }, 503);
    }
    if (check.outcome === "rejected") {
      // The id and the categories only: never the image.
      console.warn("Profile photo rejected by moderation:", { userId: user.id, categories: check.categories });
      return json({ error: PHOTO_REJECTED }, 422);
    }
  }

  const { data: before, error: readError } = await service
    .from("user_profiles")
    .select("avatar_url")
    .eq("id", user.id)
    .maybeSingle();
  if (readError || !before) {
    console.error("Could not read the profile before a photo change:", readError);
    return json({ error: PHOTO_NOT_SAVED }, 500);
  }

  const path = avatarPath(user.id, crypto.randomUUID(), type as AvatarType);
  const bucket = service.storage.from(AVATAR_BUCKET);
  const { error: uploadError } = await bucket.upload(path, bytes, {
    contentType: type,
    cacheControl: CACHE_CONTROL,
    upsert: false,
  });
  if (uploadError) {
    console.error("Could not store the profile photo:", uploadError);
    return json({ error: PHOTO_NOT_SAVED }, 500);
  }

  const { data: profile, error: saveError } = await service
    .from("user_profiles")
    .update({ avatar_url: `${publicBase()}${path}` })
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .maybeSingle();
  if (saveError || !profile) {
    console.error("Could not save the profile photo:", saveError);
    await bucket.remove([path]).catch(() => {});
    return json({ error: PHOTO_NOT_SAVED }, 500);
  }

  await deleteOwn(before.avatar_url as string | null, user.id);
  return json(profile);
}

export async function DELETE() {
  const user = await signedInUser();
  if (!user) return json({ error: "Sign in to change your photo" }, 401);

  const service = createServiceClient();
  const { data: before, error: readError } = await service
    .from("user_profiles")
    .select("avatar_url")
    .eq("id", user.id)
    .maybeSingle();
  if (readError || !before) {
    console.error("Could not read the profile before removing its photo:", readError);
    return json({ error: "Couldn't remove the photo. Try again in a moment." }, 500);
  }

  const { data: profile, error } = await service
    .from("user_profiles")
    .update({ avatar_url: null })
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .maybeSingle();
  if (error || !profile) {
    console.error("Could not clear the profile photo:", error);
    return json({ error: "Couldn't remove the photo. Try again in a moment." }, 500);
  }

  await deleteOwn(before.avatar_url as string | null, user.id);
  return json(profile);
}

/**
 * Delete the photo the profile has moved off, when it is an upload in this
 * user's own folder (an older external URL is left alone). The profile is
 * already right, so a failure here is an orphaned file, logged, not an error.
 */
async function deleteOwn(url: string | null, userId: string) {
  const path = ownAvatarPath(url, userId, publicBase());
  if (!path) return;
  try {
    const { error } = await createServiceClient().storage.from(AVATAR_BUCKET).remove([path]);
    if (error) console.error("Could not delete the previous profile photo:", error);
  } catch (error) {
    console.error("Could not delete the previous profile photo:", error);
  }
}
