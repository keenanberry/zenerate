import { cache } from "react";
import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/**
 * The signed-in user for this request, or null. Wrapped in React's `cache`,
 * so the `(app)` layout, a page and the reads it makes share one
 * `auth.getUser()` per server render rather than each asking Supabase Auth.
 * Outside a render (a server action, a route handler) `cache` does not
 * memoize, so the read helpers in the `actions.ts` files that use it still
 * ask Supabase Auth themselves there, exactly as before.
 */
export const getSessionUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export interface Viewer {
  user: User | null;
  /** user_profiles.display_name; null when unset, signed out, or unreadable. */
  displayName: string | null;
  /** user_profiles.avatar_url, the profile photo; null on the same terms. */
  avatarUrl: string | null;
}

/**
 * The signed-in user, their display name and photo, once per server render:
 * the layout's avatar and the Library header's both read it. A failed profile
 * read is logged and leaves both null, so the avatar falls back to the
 * email's letter (`initials`) rather than failing every page.
 */
export const getViewer = cache(async (): Promise<Viewer> => {
  const user = await getSessionUser();
  if (!user) return { user: null, displayName: null, avatarUrl: null };

  const supabase = await createClient();
  const { data: profile, error } = await supabase
    .from("user_profiles")
    .select("display_name, avatar_url")
    .eq("id", user.id)
    .maybeSingle<{ display_name: string | null; avatar_url: string | null }>();
  if (error) console.error("Could not read the profile for the avatar:", error);
  return { user, displayName: profile?.display_name ?? null, avatarUrl: profile?.avatar_url ?? null };
});
