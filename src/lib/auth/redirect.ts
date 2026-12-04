/** Where the password reset email's link lands once its code is exchanged. */
export const RESET_PASSWORD_PATH = "/reset-password";

/**
 * The `redirectTo` passed to `resetPasswordForEmail`. The recovery template links to
 * `{{ .ConfirmationURL }}`, which Supabase verifies and then redirects here with a PKCE
 * `code`; the callback route exchanges it and forwards to the reset page.
 */
export function resetPasswordRedirectUrl(origin: string): string {
  return `${origin}/auth/callback?next=${encodeURIComponent(RESET_PASSWORD_PATH)}`;
}

/**
 * Accepts only a same-origin path, so `next` cannot send anyone off the site.
 * URL parsers drop tabs and newlines and read `\\` as `/`, so `/\t/evil.example`
 * would resolve to another host: control characters and backslashes are refused
 * outright, and what is left must resolve to this origin.
 */
export function safeNextPath(next: string | null, fallback: string): string {
  if (!next || !next.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(next)) return fallback;
  try {
    const base = "http://same-origin.invalid";
    if (new URL(next, base).origin !== base) return fallback;
  } catch {
    return fallback;
  }
  return next;
}
