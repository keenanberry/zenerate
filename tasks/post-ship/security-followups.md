# Security Follow-ups from the Pre-Signup Review

**Status:** Not started
**Priority:** Post-ship

## Why it matters
The review of 2026-12-04 (room ZEN-37) found nothing critical. The fixes that mattered
before signups shipped with it: security headers, the avatar URL lock and Popular
counting listeners (`20261204000000_pre_signup_hardening.sql`), and the studio chat cost
bound. These are the low findings it left, each a direct PostgREST call a signed-in user
could make, or hardening. None leaks another user's private data.

## The findings
- **Signed-in users can read `user_id` and `prompt` of public meditations.**
  `20261001000000` grants table-level SELECT on `meditations` to authenticated; the
  column list in `20261030000058` covers anon only. `user_id` is an opaque id, but it ties
  a private-profile author's public meditations together. Fix: grant authenticated the
  anon column list plus what owners need, and serve owner-only columns (`user_id`,
  `prompt`, `audio_path`) through a security-invoker view or RPC filtered on
  `auth.uid()`. Every owner read in `src/` must move with it, so it is not a small change.
- **Owners can edit a published meditation's `script`, `tags` or `settings` directly**,
  skipping the draft-and-render flow (`20261030000058:33`), so the page can stop matching
  its audio. Fix: a BEFORE UPDATE trigger refusing `script`/`settings` changes once the
  status is `processing_audio` or `completed`, for anyone but the service role.
- **No length limits** on `tags` (count), `settings` (size), `collections.name` and
  `description`, `chats.title`, `meditations.prompt`. Storage abuse only; add checks.
- **`meditation_plays` grows without a bound.** Popular now counts listeners, but a user
  can still insert any number of their own rows. Fix: a unique index on
  `(user_id, meditation_id, date_trunc('hour', played_at))`, or insert plays server-side.
- **Free audio retries are not counted against the global monthly cap**
  (`20261203000000_free_retry_once.sql`), so ElevenLabs spend can reach about twice the
  cap if many renders fail. Count them, or keep headroom.
- **Favorites and collection items accept a private meditation's id**
  (`20250221000000:58-62,75`); success versus a foreign-key error reveals the id exists.
  UUIDs are not guessable. Fix: `exists(select 1 from meditations m where m.id = meditation_id)`
  in both insert policies.
- **Avatars: no count limit** inside a user's own folder (free 1 MB hosting). Fix: a
  fixed object name in the upload policy, e.g. `name = auth.uid()::text || '/avatar.webp'`.
- **Auth redirects build the host from `Host`** (`src/app/(auth)/auth/callback/route.ts:10`,
  `src/lib/supabase/middleware.ts:51`). Safe on Vercel; use `NEXT_PUBLIC_SITE_URL` in
  production anyway.
- **Hardening:** `reserve_audio_generation` and `reserve_script_generation` use
  `search_path = public` rather than `''` (service-role only); leftover TRUNCATE, TRIGGER
  and REFERENCES grants to anon and authenticated on the original six tables; production's
  `meditation-audio` bucket is not created by a migration.
- **A full content security policy.** `next.config.ts` sends `frame-ancestors 'none'` and
  friends; a script/style CSP needs the inline install script hashed and Sentry, Supabase
  and the Gateway's image hosts allowed.
- **GitHub Actions:** pin `actions/checkout` and `actions/setup-node` by SHA, or allow only
  GitHub-owned actions.
