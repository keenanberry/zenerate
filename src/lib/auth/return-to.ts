/**
 * Sign-in that returns you to where you were (card ZEN-33). Every signed-out
 * "Sign in" carries the page it was tapped on as `?next=`, which /login, the
 * auth callback and the proxy all check with `safeNextPath`.
 *
 * A signed-out bookmark tap also asks for the bookmark: it adds
 * `bookmark=<meditation id>` to the page it returns to. /login reads it to say
 * why it is asking, and once signed in the page saves that bookmark and drops
 * the parameter (`applyBookmarkIntent`), so a reload never repeats it.
 */

/** The query parameter a signed-out bookmark tap adds to `next`. */
export const BOOKMARK_INTENT = "bookmark";

const MEDITATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Sign in, then back to `returnTo` (a path with its query). */
export function signInHref(returnTo: string): string {
  return `/login?next=${encodeURIComponent(returnTo)}`;
}

/**
 * The sign-in link for the page at `pathname` + `search`. The landing page
 * and the auth pages themselves keep the plain link: from those, sign-in
 * lands in the Library.
 */
export function signInHrefFor(pathname: string, search = ""): string {
  if (
    pathname === "/" ||
    pathname === "/login" ||
    pathname.startsWith("/auth/") ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password"
  ) {
    return "/login";
  }
  return signInHref(`${pathname}${search}`);
}

/** `path` (with any query) with the bookmark intent for `meditationId` added. */
export function withBookmarkIntent(path: string, meditationId: string): string {
  const url = new URL(path, "http://x");
  url.searchParams.set(BOOKMARK_INTENT, meditationId);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The meditation a `next` path asks to bookmark, or null when it asks for none. */
export function bookmarkIntent(next: string): string | null {
  const id = new URL(next, "http://x").searchParams.get(BOOKMARK_INTENT);
  return id && MEDITATION_ID.test(id) ? id : null;
}

/**
 * `path` without its bookmark intent. Where a signed-in visitor is sent on from
 * /login without signing in (Back from where sign-in landed), the bookmark was
 * already saved, and may since have been removed: it must not be saved again.
 */
export function withoutBookmarkIntent(path: string): string {
  const url = new URL(path, "http://x");
  if (!url.searchParams.has(BOOKMARK_INTENT)) return path;
  url.searchParams.delete(BOOKMARK_INTENT);
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Acts on a bookmark intent in the current URL, once: drops the parameter
 * with `replace` first (so a reload, or this running again before the save
 * returns, finds nothing to do), then saves. Saving is a PUT, idempotent, so
 * a meditation already bookmarked stays bookmarked. Returns the meditation id
 * acted on, or null.
 */
export function applyBookmarkIntent(
  location: { pathname: string; search: string; hash?: string },
  replace: (href: string) => void,
  save: (meditationId: string) => void,
): string | null {
  const params = new URLSearchParams(location.search);
  if (!params.has(BOOKMARK_INTENT)) return null;
  const id = params.get(BOOKMARK_INTENT);
  params.delete(BOOKMARK_INTENT);
  const query = params.toString();
  replace(`${location.pathname}${query ? `?${query}` : ""}${location.hash ?? ""}`);
  if (!id || !MEDITATION_ID.test(id)) return null;
  save(id);
  return id;
}
