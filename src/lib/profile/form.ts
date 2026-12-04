import { parseProfileUpdate, type Profile, type ProfileUpdate } from "./profile";

/**
 * What the account page's profile form holds: text as typed, plus the switch.
 * The photo is not a field: it saves on its own as soon as it is picked
 * (avatar-flow.ts), still through the same PATCH.
 */
export interface ProfileFormValues {
  display_name: string;
  bio: string;
  is_public: boolean;
}

export type ProfileField = keyof ProfileFormValues;

export function toFormValues(profile: Pick<Profile, ProfileField>): ProfileFormValues {
  return {
    display_name: profile.display_name ?? "",
    bio: profile.bio ?? "",
    is_public: profile.is_public,
  };
}

const TEXT_FIELDS = ["display_name", "bio"] as const;

/**
 * The fields that differ from what was last saved, as a PATCH body for
 * /api/profile, or null when nothing changed. Text compares trimmed, as the
 * API stores it, so stray spaces alone are not a change.
 */
export function changedFields(
  saved: ProfileFormValues,
  values: ProfileFormValues,
): Partial<ProfileFormValues> | null {
  const body: Partial<ProfileFormValues> = {};
  for (const field of TEXT_FIELDS) {
    if (values[field].trim() !== saved[field].trim()) body[field] = values[field];
  }
  if (values.is_public !== saved.is_public) body.is_public = values.is_public;
  return Object.keys(body).length > 0 ? body : null;
}

/**
 * Each field's problem, checked one field at a time by the same parser the
 * API runs, so the form names the field and refuses exactly what the server
 * would. Only the last, most specific message is kept.
 */
export function fieldErrors(body: Partial<ProfileFormValues>): Partial<Record<ProfileField, string>> {
  const errors: Partial<Record<ProfileField, string>> = {};
  for (const [field, value] of Object.entries(body) as [ProfileField, unknown][]) {
    const result = parseProfileUpdate({ [field]: value });
    if (!result.ok) errors[field] = result.error.split("; ").at(-1);
  }
  return errors;
}

/** A save that never reached the API: already a plain sentence. */
export const OFFLINE = "Couldn't reach the server. Check your connection and try again.";

export type SaveResult = { ok: true; profile: Profile } | { ok: false; error: string };

/** PATCH /api/profile. The API's own message comes back on a refusal. */
export async function saveProfile(
  body: ProfileUpdate | Partial<ProfileFormValues>,
  fetchImpl: typeof fetch = fetch,
): Promise<SaveResult> {
  let res: Response;
  try {
    res = await fetchImpl("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: OFFLINE };
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = data && typeof data.error === "string" ? data.error : "Couldn't save your profile";
    return { ok: false, error };
  }
  // A 200 that isn't the stored row (a proxy's HTML page, say) is not a save
  // the form can show; treating it as one would crash on the missing fields.
  if (!data || typeof data !== "object" || typeof data.is_public !== "boolean") {
    return { ok: false, error: "Couldn't save your profile" };
  }
  return { ok: true, profile: data as Profile };
}
