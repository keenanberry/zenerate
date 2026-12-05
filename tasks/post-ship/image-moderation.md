# Image Moderation for Uploads

**Status:** Profile photos shipped (2026-12-05, ZEN-37): checked at upload, server-only
writes, daily cap, takedown by hand. Left: known-image hash matching, custom cover uploads,
rechecking photos stored before the check, and a Report link for profiles (see "What is
left").
**Priority:** The shipped part was before signups open (Phase 6). What is left is post-ship.
**Related:** [Public content moderation](./public-content-moderation.md),
[Generated cover art](./generated-cover-art.md) (custom uploads),
`docs/superpowers/specs/2026-11-21-avatar-upload-design.md`

## Why it matters

Profile photos shipped 2026-11-21 (#149). A photo shows to strangers wherever a public
profile's author line appears, and nothing checks what it is. Custom cover uploads, when
they come, show on Discover. Apps that display user-uploaded images to strangers
normally check them automatically at upload and reject sexual, violent or hateful
images; many also match uploads against databases of known child sexual abuse material.

## What shipped (2026-12-05)

- **Uploads go through the server.** The browser still centre-crops and re-encodes the
  photo (512px WebP/JPEG, EXIF stripped), then POSTs the bytes to `/api/profile/avatar`
  (`src/app/api/profile/avatar/route.ts`). In order: sign-in; 1 MB (header, then a capped
  read); type, by magic bytes matching the declared WebP or JPEG; the daily cap; the check;
  then a service-role write to `avatars/<user id>/<random>.<ext>`, `avatar_url`, and the
  delete of the previous own photo. `DELETE` clears and deletes. `PATCH /api/profile` no
  longer accepts `avatar_url`.
- **No browser path left.** Migration `20261205000000` drops all four owner-folder
  policies on the bucket (insert, update, delete, select); public URLs need none.
- **The check:** OpenAI's `omni-moderation-latest` (free) through the Vercel AI Gateway,
  with the Gateway's own credential (`AI_GATEWAY_API_KEY`, else OIDC); no OpenAI key
  (`src/lib/profile/moderation.ts`). Refused when `flagged`, when `sexual/minors` scores over
  0.01, or when `sexual` scores over 0.2. OpenAI documents `sexual/minors` as text-only, so
  it scores 0 for an image today; the strict `sexual` line is the real guard there.
  OpenAI's API data policy (checked 2026-12-05): API data is not used for training, and
  `/v1/moderations` keeps no abuse-monitoring logs.
- **Fail closed:** in production with no Gateway credential every upload is refused
  ("paused") and an error logged; elsewhere the check is skipped with a warning. A check
  that errors or takes over 10 s refuses the upload. Nothing unchecked is stored.
- **Quota:** 10 uploads per user per rolling 24 hours (`PER_USER_DAILY_AVATAR_UPLOADS`),
  in the service-role-only `avatar_upload_events` ledger via `reserve_avatar_upload`. Every
  upload that reaches the check counts, refused or not.
- **Logging:** a rejection is `console.warn` with the user id and categories, never the
  image. Sentry is not called.
- **Takedown:** by hand, `tasks/OPERATOR-TODO.md`, "When a report arrives".
- `/privacy` names OpenAI and the Gateway; `/terms` says photos are checked; the Account
  page says so under the photo buttons, linking to `/terms#be-decent`.

## What is left

- **Known-image hash matching** (CSAM databases such as PhotoDNA or Cloudflare's CSAM
  scanning). OpenAI's model does no matching and, by OpenAI's own docs, does not score
  `sexual/minors` for images. OpenAI's CSAM image classifier is for approved
  organizations only.
- **Custom cover uploads**, when they come: reuse `moderateImage` and the same route
  shape.
- **Rechecking photos stored before the check** (any uploaded before 2026-12-05). There
  were only the operator's when it shipped; a one-off script over `user_profiles` with an
  `avatar_url` in the bucket would do it.
- **A Report link on profiles.** Today a report comes by email.

## Before (for the record)

The browser uploaded **straight to Storage** with the user's session (`avatars/<user_id>/…`,
owner folder policies), and `PATCH /api/profile` accepted only a URL in the caller's own
folder.

## Scope sketch

- **Route uploads through the server.** A route handler receives the processed image,
  runs the check, and only then writes to Storage with the service role. The direct
  browser upload and its insert/update policies go away.
- **The check.** Candidates: OpenAI's moderation endpoint (free, accepts images), AWS
  Rekognition `DetectModerationLabels`, Google Cloud Vision SafeSearch, Sightengine, Hive
  (paid, roughly a tenth of a cent per image). A small Claude model can classify images
  but is not built for this and does no known-image matching. Pick one; reject with a
  plain message; log rejections without storing the image.
- **Upload quota** (from the #149 review): today any signed-in user can upload unlimited
  1 MB public objects. Cap uploads per user per day.
- **Report and take down.** A way to report a profile, and an operator takedown that
  clears `avatar_url` and deletes the object, as the meditation Report link works.
- `/privacy` and `/terms` say photos are checked automatically.

## Decisions

- Provider: OpenAI's moderation endpoint through the AI Gateway (operator, 2026-12-05).
- An existing photo a later check would reject: not rechecked yet ("What is left").
- Custom cover uploads: not served by this route yet; the check is reusable.
