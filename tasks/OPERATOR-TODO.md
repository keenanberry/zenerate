# Operator TODO

Everything left before signups open that only the operator can do: a phone, a dashboard, an
account, or a judgment call. Agents keep this file current. When you finish an item, tick it
and add the date, or tell an agent and it will. Each item names the task file with the detail.

Last updated: 2026-12-18. Sections are in the order to do them. Live sandbox snapshot: `snap_sXOy59qkIhIo95G7Y9N33oAaAPMY` (2026-11-16, task 60: peaks, 128 kbps), the only one; the two before it were deleted once it had rendered in production.

## Before signups open

The launch-gate audit of 2026-12-02 left four items. The `/privacy` fix merged on
2026-12-02 (#172, Gateway carries studio chats; #174, the chat-retention claim). The
security review of 2026-12-04 (room ZEN-37) found nothing critical, but it adds the merges
and repo settings below. All of these need you. In this order:

1. **Merge the ZEN-37 pull requests** after CI and review: the security fixes (headers,
   avatar URL lock, Popular counts listeners; its migration deploys on merge) and the
   studio chat cost bound. Neither needs a step from you beyond the merge.
2. **GitHub → the repo → Settings** (a public repo; all free):
   - Code security: turn on **Secret scanning**, **Push protection** and **Dependabot
     alerts** (and security updates). On 2026-12-04 all were off.
   - Rules → Rulesets → "main branch protection": add **Require a pull request** and
     **Require status checks** with `check`. Today it blocks only deletion and force
     pushes, and every push to `main` migrates production.
3. **Two dashboard looks** the review could not do from a terminal:
   - Vercel → the project → Settings → Git: **fork pull requests need authorization**
     before they build (otherwise a fork's PR builds with Preview's variables).
   - Supabase → the project → Branching: **off**, or its previews private. A preview
     branch runs `supabase/seed.sql`, which makes `alice` and `bob` with `password123`.
4. **One studio chat in production**, on the phone: start a meditation and let the agent
   write the script. Then Vercel → AI Gateway → Logs: the request shows provider
   `anthropic` and BYOK. Nobody has watched a production chat since #166, and the CLI
   cannot show it (Hobby keeps runtime logs for 30 minutes). BYOK itself is confirmed:
   a Gateway call with this project's token ran on `credentialType: "byok"` at cost 0.
   Make one cover in that chat too: it closes the ZEN-25 check in section 5.
5. **Supabase → Organization → Usage:** write the storage and egress figures here, on the
   day (section 8). The cycle reset on 30 Nov, so this is the first clean baseline, and
   it also covers the week-after look at cover egress (section 5).
6. **Turn on the CAPTCHA (Cloudflare Turnstile), in this order.** Throwaway accounts can
   use up the shared caps: 9 accounts × 3 renders spend the month's global 25, and about 67
   use the 2,000 daily chat turns. Email confirmation (`mailer_autoconfirm: false`) slows a
   script but doesn't stop one. The widget is built (ZEN-37 PR): `/login` (emailed code,
   password sign-in, sign-up, "Send a new code") and `/forgot-password` send a Turnstile
   token when `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is set, and nothing when it isn't. Google
   sign-in needs none. **Order matters:** once Supabase enforces CAPTCHA, every request
   without a token is refused, so the widget must be live in production first, or nobody
   can sign in by email.
   1. Cloudflare dashboard → Turnstile → Add widget (free). Name `Zenerate`; hostnames
      `www.zeneratestudio.com` and `zeneratestudio.com`; widget mode **Managed**; no
      pre-clearance. Copy the **site key** and the **secret key**.
   2. Vercel → the project → Settings → Environment Variables: add
      `NEXT_PUBLIC_TURNSTILE_SITE_KEY` = the site key, for **Production** and **Preview**.
      Preview URLs are `*.vercel.app`, which the widget's hostnames don't cover, so there
      the widget can't run: the page says so and sends the request without a token. That
      works until step 5; after it, email sign-in on a preview URL is refused wherever
      Preview talks to the production Supabase project. Add a preview hostname to the
      widget then if you need one.
   3. Merge the CAPTCHA pull request after CI and review.
   4. Wait for that production deploy to finish (Vercel → Deployments: Ready). The value is
      inlined at build time, so a deploy started before step 2 has no widget; redeploy if
      so. Check: open `https://www.zeneratestudio.com/login` signed out; DevTools →
      Network shows `challenges.cloudflare.com` loading, and "Continue with email" becomes
      clickable after a moment.
   5. Only then: Supabase → Authentication → Attack Protection → Enable Captcha protection
      → provider **Turnstile** → paste the **secret key** → Save.
   6. Check: sign in on the phone with an emailed code, and request a password reset. Both
      work. If email sign-in breaks, turn Captcha protection off again in Supabase first
      (that restores sign-in at once), then look.
7. **Merge the photo moderation PR (ZEN-37), then check one upload in production.** Profile
   photos now go through `POST /api/profile/avatar`, which checks each one with OpenAI's
   free moderation model (`omni-moderation-latest`) through the **AI Gateway** before
   storing it, and caps uploads at 10 per user per day. It needs **no new key**: it uses
   the same Gateway credential as the studio chat (the deployment's OIDC token), so there is
   nothing to set in Vercel before merging. Its migration deploys on merge and drops the
   browser's storage policies on `avatars`, so the old direct upload stops working the
   moment it applies; the new code ships in the same merge. Production refuses every photo
   ("Photo uploads are paused") if it ever has no Gateway credential, rather than store one
   unchecked. After the merge, on the phone: Account → Add photo, pick an ordinary photo,
   and it saves. Then Vercel → AI Gateway → Logs shows an `omni-moderation-latest` request
   (check its cost: OpenAI's endpoint is free, but confirm the Gateway does not bill it, or
   whether it wants an OpenAI BYOK key like Anthropic's). Rejections log in Vercel's runtime
   logs as `Profile photo rejected by moderation` with the user id and categories, never
   the photo. Taking down a photo by hand: "When a report arrives", below. Detail:
   `tasks/post-ship/image-moderation.md`.
8. **Supabase → Auth → enable signups.** Authentication → Sign In / Providers → turn on
   "Allow new users to sign up", then Save. Check from any terminal:
   `curl -s https://xnvqjqobegcpkigkmoct.supabase.co/auth/v1/settings -H "apikey: <publishable key>"`
   now shows `"disable_signup": false` (2026-12-04: still `true`, with Google and email on).

Checked from a terminal on 2026-12-04 (ZEN-37): the ZEN-25 migration is live
(`cover_generation_events` exists and `reserve_cover_generation` takes `p_daily_cap`;
called with the anon key it answers `permission denied`), and the `avatars` bucket is
public, 1 MB, `image/webp` and `image/jpeg` only, and lists `[]` signed out.

Nothing else in this file blocks signups. The other open items are phone polish (section
4), Sentry's first real report, informational dashboard looks, and section 9.

## 1. Protect the spend (do first)

- [x] 2026-11-06: Anthropic auto-reload **on** with a **$50 monthly spend limit**. The
      balance never runs dry, and the limit blocks requests until the next billing cycle;
      at the launch caps expected spend is a few dollars, so hitting $50 is itself the
      abuse signal. The measurement scripts and seeding draw on the same workspace.
      The original item, for the record: set a monthly spend limit and auto-reload. The account ran dry once during
      agent test runs on 2026-10-21, and seeding runs about 24 agent chats. Consider a
      separate key for dev/testing, so test runs can't take production down.
      **2026-10-30:** the pre-launch audit found the daily chat ceiling and the render
      caps can both be bypassed by a signed-in user until ship task 58 merges, so this
      limit is the only real bound on what one account can spend. Set it before seeding
      resumes, not just before signups.
      **2026-10-31:** at the launch caps (3 renders a month, 30 chat turns a day, 25 renders
      globally) the Anthropic share is a few dollars a month; **$25 a month** leaves room.
      The cost model is in `tasks/post-ship/paid-tier.md`.
- [x] 2026-11-06: ElevenLabs → Subscription: auto top-up (usage-based billing) is **off**,
      so the plan's 30k credits are the hard stop rather than an open-ended bill.
- [x] 2026-11-06: ElevenLabs → usage notifications: one at **80%** (24k credits). The global cap of 25
      renders uses about 23k, and the exempt operator accounts (`QUOTA_EXEMPT_USER_IDS`)
      are not counted by that cap, so this is the only warning that your own renders
      are eating the headroom. Set it lower if you render a lot yourself.

## 2. Quick dashboard items

- [x] 2026-11-08: `privacy@zeneratestudio.com` forwards. ImprovMX, one alias (`privacy`,
      no catch-all), free plan, forwarding only. The apex MX (`mx1`/`mx2.improvmx.com`) and
      SPF (`v=spf1 include:spf.improvmx.com ~all`) are in Vercel DNS and resolve publicly;
      a test mail from another account arrived. `/privacy` and `/terms` (15, 38) and the
      Report link (53) all point here. Replies go out from the operator's own address;
      Resend's SMTP relay would let Gmail send as privacy@ if that ever matters.
- [x] 2026-11-08: DMARC record added: `_dmarc.zeneratestudio.com` TXT `v=DMARC1; p=none;
      rua=mailto:privacy@zeneratestudio.com`, resolving publicly. Gmail and Yahoo demote
      mail from domains without one, which is where the sign-in codes go. Aggregate
      reports (daily XML from each big mailbox provider) land in the privacy inbox; move
      `rua` to a separate alias if they get noisy.
- [x] 2026-11-08: the old `PER_USER_MONTHLY_SCRIPT_LIMIT` and `MAX_GLOBAL_MONTHLY_SCRIPT_GENERATIONS`
      are not set in Vercel, Production or Preview (`vercel env pull` of both). Nothing reads
      them since 29.
- [x] 2026-11-16: Supabase → Auth → URL Configuration: `https://www.zeneratestudio.com/auth/callback**`
      is in Redirect URLs, and a full password reset with your own account worked (11).

### Sentry error tracking (51)

**2026-11-08: Sentry is on in production.** Org `keenan-berry-personal`, project `zenerate`.
The four variables are in Vercel for Production and Preview, production was redeployed, the
build log says "Successfully uploaded source maps to Sentry", the served bundles carry the
DSN and Sentry's debug ids and no source-map comments, and an error thrown on the live site
reached the ingest endpoint (200). Until that day nothing was configured: a 2026-11-06 note
claiming the bundle carried the DSN was wrong. Left below: the two Sentry-side settings and
a look at the first real report.

- [x] 2026-11-08: Sentry account on the free plan, Next.js project `zenerate`. The project was
      recreated once during setup, which changes the DSN; the DSN in Vercel is the current
      one (Settings → Projects → zenerate → Client Keys).
- [x] 2026-11-08: Organization Auth Token created and stored in Vercel as a sensitive
      variable. To check such a token, call `/api/0/organizations/<org>/releases/` with it
      (200); `/organizations/<org>/` answers 403 for an org token, which is normal.
- [x] 2026-11-08: `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT` and
      `SENTRY_AUTH_TOKEN` set for Production and Preview (the first three by an agent with
      `vercel env add NAME --environment production,preview`, the token by the operator from
      the clipboard with `--sensitive`), then `vercel redeploy` of the current production
      deployment.
- [x] 2026-11-16: Sentry project → Settings → Security & Privacy: turn on **Prevent Storing of IP
      Addresses** and leave the Data Scrubber on. `/privacy` says reports carry no IP address.
- [x] 2026-11-16: Alerts: keep the default new-issue email, and add an issue alert for **more than 5
      users affected in an hour**.
- [x] 2026-11-08: the redeploy's build log shows "Successfully uploaded source maps to
      Sentry". Two test events are in the project from that day (an info message and a
      thrown error from injected code); resolve or delete them.
- [ ] The first real report should have a readable stack trace and a user id, and no
      email or message text. The test error came from injected code, so it says nothing
      about source maps.

### Google sign-in (57)

Needed before the Google button works in production; the emailed code needs only the
email steps. 2026-10-30, and again 2026-11-06: production's auth settings list only the
email provider. Do the email steps **before task 57 merges**: until they are done, production
mails a link where the new `/login` asks for a code. Until Google is on, the button says
"Google sign-in isn't available right now" and nothing breaks.

- [x] 2026-11-16: Google Cloud Console → a new project → **OAuth consent screen**: External, app name
      Zenerate, support email, the `zeneratestudio.com` domain, links to `/privacy` and
      `/terms`. Scopes: the defaults only (email, profile, openid), so no app review. Publish
      it to Production, or only test users can sign in. A logo triggers brand verification
      (a few days); leave it off unless you want to wait.
- [x] 2026-11-16: **Credentials** → Create OAuth client ID → Web application. Authorized redirect URI:
      `https://xnvqjqobegcpkigkmoct.supabase.co/auth/v1/callback` (Supabase shows the exact
      one on the Google provider page). For local testing, a second client with
      `http://127.0.0.1:54321/auth/v1/callback` (`.env.example` says how to use it locally).
- [x] 2026-11-16: Supabase → Authentication → Sign In / Providers → **Google**: on, with the client ID
      and secret.
- [x] 2026-10-25: Supabase → Authentication → Emails: paste the **Magic Link** template from
      `supabase/templates/magic_link.html` with the subject "Your Zenerate sign-in code", and
      replace **Confirm signup** with `confirmation.html`, subject "Your Zenerate sign-up
      code". Both now show a 6-digit code and no link; a password sign-up confirms with the
      code too.
- [ ] Supabase → Authentication → Emails → **Reset Password**: paste `supabase/templates/recovery.html`
      (subject "Reset your Zenerate password") once the PR that moves the reset to a code is
      deployed. The email then carries a 6-digit code, typed on `/forgot-password`, instead of a
      link that only worked in the browser that asked for it (it failed from the installed
      iPhone app). Until it is pasted, the old link still works where it did.
- [x] 2026-10-25: Supabase → Authentication → Sign In / Providers → **Email**: Email OTP
      Length **6** and Email OTP Expiration **3600**. `/login` and the emails say six digits and an hour.
- [x] 2026-11-16: Know that Google's consent screen will say "continue to xnvqjqobegcpkigkmoct.supabase.co"
      unless you buy Supabase's custom domain add-on. It works either way.

### Studio chat on AI Gateway (ZEN-16, `tasks/post-ship/ai-gateway.md`)

Merging the ZEN-16 pull request moves every studio chat turn onto the Gateway at once, with
no fallback to the direct Anthropic key. Do these **before it merges**:

- [x] 2026-12-02 (audit): BYOK is on. A one-token Gateway call to `anthropic/claude-haiku-5.5`
      with this project's OIDC token returned `providerAttempts[0].credentialType: "byok"`
      and `cost: "0"`; production has no `AI_GATEWAY_API_KEY`, so it uses the same team's
      OIDC token. The original item: Vercel → AI Gateway → BYOK: add the Anthropic key, so Claude calls bill to it and not
      to Gateway credits (the free tier's $5 a month would not last a day of chats, and may
      not include these models).
- [x] 2026-12-02 (superseded): the second eval run (2026-12-01, `docs/evals/2026-12-01-second-run.md`)
      ran Sonnet 5.5 through the Gateway with production's provider options, 21/21 with no
      API or tool errors. A production chat is still unwatched: step 2 of "Before signups
      open". The original item: with the key in place, one live check, or ask the room's lead to run it:
      `STUDIO_MODEL=claude-sonnet-5-5 npx tsx scripts/measure-studio-rewrites.ts gw 1 9` with
      `AI_GATEWAY_API_KEY` set (production's model, and scenario 9 is the grief brief that
      exercises Sonnet 5.5's refusal fallback). Every turn should finish without an error,
      the usage line should show `cacheReadTokens` above 0 from the second step,
      `reasoningTokens` above 0 and a `gatewayCostUsd`, and the Gateway log should show the
      request as BYOK with provider `anthropic`. The Gateway falls back to its own
      credentials if the BYOK key fails, so a request logged as non-BYOK means a bad key.

## 3. Seed Discover on your iPhone (task 37)

Seeding is independent of the redesign (48–50), so it can start now. Do it on the phone and
tick the studio checks in section 4 as you go.

- [x] 2026-11-06: Make the house meditations through the studio: about 24, at least 3 per Discover
      category (`DISCOVER_CATEGORIES` in `src/lib/meditation/tags.ts`). Ambience is live, so
      pick beds as you go.
- [x] 2026-11-06: Make public the ones you'd show a stranger. Keep tests and anything personal private.
- [x] 2026-11-06: Mark 6–8 of the best as house picks. Until then Popular and Picked for you stay hidden
      on Discover, and the landing page shows the newest instead:
      `update public.meditations set is_featured = true where id in ('…');`
- [x] 2026-11-06: Note anything the agent did badly while seeding (unneeded questions, a missed length,
      wrong tags) and file it as an issue.

## 4. Phone checks (iPhone: Safari and the installed app)

While seeding:

- [x] 2026-11-06: Studio: tap the input. The composer rides just above the keyboard with the conversation
      visible. No sideways scroll after audio appears in the chat (39).
- [x] 2026-11-06: A sound preview and an ambience preview play (34, 40).
- [x] 2026-11-06: Landing page: swiping over the demo card still scrolls the page (46).
- [x] 2026-11-06: Tag remove buttons on a meditation page are easy to tap (33).

After the redesign merges (these replace the old 35, 42 and 43 checks):

- [x] 2026-11-06: Library rows (48, 55): tapping anywhere on a row, cover included, opens the
      meditation's page; long titles end in "…".
- [x] 2026-11-06: Library and Discover rows, covers and category tiles, in both themes (48, 49).
- [x] 2026-11-06: The Collections tab artwork, a collection page and a meditation page's tag line;
      a dropdown (the Discover tag filter) shows its groups clearly (54, #89).
- [x] 2026-11-06: Studio: "Make the audio" and "Change something", whether "Change something"
      raises the keyboard, and Make audio staying at full strength while it starts (50).
- [x] 2026-11-06: Meditation page and session player (55), in Safari and the installed app: Play opens
      the full-screen session; play, pause, both 15s skips and dragging along the waveform
      work; the chevron minimizes while the audio plays on, and Play ("Playing · … left")
      reopens it at the right place. Lock the phone with the session open: the lock screen
      shows the title, artwork and controls, and they work. "Show script" in the session's
      "…" opens the script on the page, following the audio.
- [x] 2026-11-06: Studio audio card (56): when it appears the whole card is on screen with the voice
      row visible; Listen plays each voice and bed through the speaker, the playing one says
      Stop, and starting another stops it; Change opens the list and Done folds it. After
      one render, the next card says "Same as last time" on the voice and background you
      used. The meditation page's Generate Audio panel has the same rows.
- [x] 2026-11-06: Sign-in (57), in Safari **and the installed app**, signed out: Continue with Google
      lands you in your Library inside the same app, not in Safari; Continue with email
      sends a code that iOS offers above the keyboard, and typing it signs you in.
      The Google half waits for the provider: on 2026-11-06 production still lists only
      the email provider (section 2). 2026-11-16: production lists `google` and `email`,
      and Continue with Google signs in on the desktop browser and in the installed iPhone
      app. Signups were still off, so the sign-in linked Google to the existing account.

After the app shell's navigation merges (app shell PR 1,
`docs/superpowers/plans/2026-11-21-app-shell-navigation.md`):

- [x] 2026-11-30: Installed app on iPhone: the bottom bar (Library, Discover, Create) sits above the
      home indicator; the last row of a long list (Library, Discover) and the footer
      scroll clear of it; in the studio the bar is gone and the back chevron beside the
      chat title returns to Create. The app's start page moved from `/dashboard` to
      `/library` with no redirect: if the installed app opens to "not found", remove it
      from the Home Screen and add it again from Safari.

After the bottom sheets merge (app shell PR 3, same plan):

- [x] 2026-11-30: iPhone, in Safari and the installed app: drag a sheet closed by its handle (the
      meditation "…", say), and a short drag springs back; Add tag, Edit collection, and
      New collection inside Add to collection keep the field above the keyboard; "Add to
      collection" from the meditation "…" closes the menu and then opens the collection
      sheet; with the theme on Light, the session player's "…" sheet is dark.
- [x] 2026-11-30: iPhone: on Library → Collections, a collection's "…" → Edit collection opens the
      Edit sheet with the keyboard up on Name, and the keyboard stays up (it must not drop
      a moment later as the menu sheet finishes closing).
- [x] 2026-11-30: iPhone, after the avatar upload PR merges: on Account, Add photo → pick a photo from the
      library (and once from the camera). The circle shows the middle of the photo and the
      Library header's avatar shows it too. Change photo to a different one, then Remove; each
      time the avatar updates without a reload of your own. Safari cannot encode WebP, so the
      stored file is a JPEG there (`docs/superpowers/specs/2026-11-21-avatar-upload-design.md`).
- [x] 2026-11-30: iPhone, after the install-prompt PR merges, in **Safari** (not the installed app): the
      Library opens with a "Get the Zenerate app" card above the rows. Show me how → a sheet
      with three steps (Share, Add to Home Screen, Add); follow them and the icon lands on the
      home screen. In the installed app, Account → App → "Install the app" says "Installed on
      this device". Back in Safari, Not now hides the card; Account → Install the app still
      opens the steps.
- [x] 2026-11-30: Installed app on the iPhone, after the install-prompt PR merges: swipe the app away in
      the app switcher, then open it cold from the home screen onto the Library. The install
      card never appears, **not even for a frame**, and the rows don't move as it loads. (The
      server cannot tell the installed app apart; a script in the page's head marks it from
      `navigator.standalone` before the first paint. If the card flashes, that marker is not
      landing in time.)
- [ ] iPhone: send yourself the Library link in Instagram (or Messages → open in a Facebook
      or LinkedIn message) and open it there. Show me how says to open the page in Safari
      first, with the address written out.
- [ ] Android phone, if one is to hand, in Chrome: the card's button reads **Install** (Chrome
      offers its own prompt once it decides the site is installable, which can take a visit or
      two; until then it reads Show me how and gives the ⋮ menu steps). Install → Chrome's
      dialog → the app installs and the card goes.

## 5. Production checks (after seeding)

- [x] 2026-11-08: revised Listening with the Heart (public, 23 min) in the studio, re-rendered
      it (about a minute), chose Keep. While the render ran, signed-out fetches of the page still
      got the old script and the old audio, with nothing of the draft in the payload; when it
      finished, both switched. Earlier versions shows one entry for the owner and nothing signed
      out (32).
- [x] 2026-11-06: Signed out, `/discover` loads with categories and shelves (36), and the landing page's
      "Hear one first" row shows meditations (45).
- [x] 2026-11-08: Share cards. A public meditation's link pasted into iMessage (desktop) showed
      the large lotus card with the meditation's title and the domain; pasted into Slack, the
      Zenerate name, the meditation's title and its description. Every page carries the same
      `og-image.png`, so the home link was not pasted separately. Facebook's debugger skipped
      (23, 26).

- [x] 2026-11-16: Share (59, PR #119). In the installed iPhone app, open a public meditation, choose
      Share from the "…" menu, and confirm the native share sheet opens with the title and
      the link.

### Launch security fixes (58, PR #107)

- [x] 2026-10-30: the longest public house meditation (30 min) narrates 2,549 characters and
      the longest script is 3,580, both well under the 6,000-character narration cap (read
      from production as `anon` before the merge).
- [x] 2026-11-16: `MAX_GLOBAL_DAILY_CHAT_TURNS` left unset in Vercel Production, so the code
      default of 2000 applies (all accounts' chat turns per 24 hours). At 30 turns per account
      a day it binds only past about 66 accounts at their cap. The operator has set a monthly
      spend limit in the Anthropic Console, which caps the bill directly.
      **2026-12-27:** the code default is now 100, so a day of worst-case turns fits the $50
      limit (ZEN-49). Sentry reports when it is reached; to allow more, set the variable in
      Vercel and raise the spend limit with it.
- [x] 2026-10-30, merged as 1fbba5b and checked signed out in production: `GET
      /meditations?select=user_id` (and `audio_path`, `audio_url`, `generation_meta`, `prompt`)
      returns 42501; `discover_meditations` returns the public columns only; `reserve_chat_turn`,
      `reserve_audio_generation` and `chat_turns` are denied to `anon`; `/`, `/discover` and a
      public meditation page load with no private column in the payload and the audio signed;
      the sitemap still lists all 14 public meditations.
- [x] 2026-11-08: **the signed-in half**, run from the operator's own session in the site's
      DevTools console with the publishable key against `https://<project>.supabase.co/rest/v1/`.
      A control GET of the operator's meditation returned 200 with one row. Every write was
      refused with 42501: PATCH of `audio_path`, `status`, `is_featured`, `user_id` and
      `generation_meta` on `meditations`; POST to `meditation_versions`; DELETE and PATCH of
      `role`, `created_at` and `parts` on `chat_messages`. Same list as
      `src/test/launch-security.db.test.ts`, which passed against local Supabase before the merge.
- [x] 2026-11-08: the re-render above was the live make-audio. Make private then Make public
      from the page menu: private returned 404 signed out and left `/discover` at once (the
      sitemap keeps it for up to an hour, as documented); public returned 200 with the new audio
      signed.

### Audio egress (60)

A meditation page now draws its waveform from peaks stored with the render and streams the
audio on play, instead of downloading the whole file on page load
(`tasks/ship/60-audio-egress.md`). Every render made before it was backfilled on
2026-11-16.

- [x] 2026-11-16: iPhone, in Safari **and the installed app**, on any meditation: a tap on Play starts it promptly, the waveform is there
      before you press it, dragging along it and both 15s skips work before and during
      play, and with the phone locked the lock screen shows the title and controls and
      they work (`use-media-session.ts`). The audio now streams instead of playing from a
      downloaded copy, which is what this checks.
- [x] 2026-11-16: the bitrate, by ear, from 192, 128 and 96 kbps samples of the same
      10-minute ocean meditation (`test-output/bitrate/` in the task's worktree): **128**.
      The three were hard to tell apart; 128 cuts every new file and every full listen by a
      third and keeps the narration at its ElevenLabs source rate. Live in the snapshot
      above; renders from before stay at 192. Supabase Pro is the answer if egress or
      storage still binds.
- [x] 2026-11-16: the backfill, which gives older renders their peaks: run now rather than
      after the 30 Nov reset, since this cycle's unused egress resets anyway. All 19 files
      (17 current, 2 earlier versions), 391,645,073 bytes downloaded once, none failed;
      every existing page streams. Then measured on Ho'oponopono: a view without play is
      90,256 bytes (was 23,469,496). Nothing should need it again, since renders write their
      own peaks; if a render ever lacks them, from the primary checkout, count first, then
      add `--yes`:
      `(set -a; . ./.env.local; NEXT_PUBLIC_SUPABASE_URL="$SOUND_EFFECTS_SUPABASE_URL" SUPABASE_SERVICE_ROLE_KEY="$SOUND_EFFECTS_SUPABASE_SERVICE_ROLE_KEY" npx tsx scripts/backfill-peaks.ts)`.
- [x] 2026-11-16: production renders on the new snapshot (`snap_sXOy59qkIhIo95G7Y9N33oAaAPMY`).
      "Cold Plunge Breath Prep" rendered at 20:21 UTC: 11 min, 128 kbps, 8,000 peaks, and it
      sounds right. Then an edit to it, re-rendered at 20:28: the new version became current
      with its own peaks, the 20:21 one went to Earlier versions with its own, and both
      draw at once. (An earlier render that day, "Opening the Door to Abundance", came from
      the snapshot in between: peaks, but 192 kbps.) The two older snapshots,
      `snap_dJAgDRqRJ9ugYNwe0QWMl7uAUIy4` and `snap_wDa4k6VWCQ7LakGT4mLq9kTAiWp8`, were then
      deleted (`audio-pipeline` skill, step 9).

### Generated covers: storage and display (cover art PR 1)

Merging PR 1 applies `20261121010000_meditation_covers.sql` to production: the public
`meditation-covers` bucket, `meditations.cover_path` and `cover_generations`, and
`discover_meditations` / `profile_meditations` recreated with `cover_path`. Nothing
generates yet, so nothing changes visibly
(`docs/superpowers/plans/2026-11-21-generated-cover-art.md`).

- [x] 2026-11-30 (Supabase check green on the merge commit; Discover and a meditation page loaded after the deploy): Right after the merge, before anything else: Supabase → Integrations (GitHub) or
      Database → Migrations shows `20261121010000_meditation_covers` as applied. This
      deploy's code selects `cover_path` on every meditation read, so if the migration
      failed (or has not applied yet), every meditation page errors and Discover, the
      Library and the landing row come up empty (Postgres 42703). If it failed: in Vercel,
      promote the previous production deployment until the migration is fixed and applied.
- [x] 2026-11-30 (verified signed out after the deploy): Right after the merge, signed out: `/discover` and the landing page still load with
      their shelves (the two functions were dropped and recreated). Then in the site's
      DevTools console with the publishable key against
      `https://<project>.supabase.co/rest/v1/`: `GET /meditations?select=id,cover_path&limit=1`
      returns 200, and `GET /meditations?select=cover_generations&limit=1` returns 42501.
- [x] 2026-12-02 (audit, from outside, not the dashboard): signed out, a cover's public URL
      returns 200 `image/webp` and listing the bucket returns `[]`. The 2 MB limit, the
      three types and the absence of policies are in the migration that applied
      (`20261121010000`, lines 58–69). The original item: Supabase → Storage:
      `meditation-covers` exists, public, 2 MB limit, WebP, JPEG and PNG, with no policies
      on it (only the service role writes covers).
- [x] 2026-11-30 (superseded): ~~Once covers exist: Vercel → Usage → Image Optimization.~~ Superseded by PR 2:
      covers are no longer optimized by Vercel (the Hobby quota would run out within a
      few hundred covers). Each is stored as a 1024px WebP and a 256px thumbnail and
      served from Supabase as stored; the egress item under PR 2 replaces this one.

### Generated covers: the studio tool (cover art PR 2)

Merging PR 2 applies `20261121020000_cover_generation_rpc.sql` to production: two new
functions, `reserve_cover_generation` and `release_cover_generation`, executable by the
service role only. The studio agent then makes a cover after each new meditation's first
script, through Vercel AI Gateway (`bfl/flux-2-klein-9b`), authenticated by the
deployment's own OIDC token: no env var to set.

- [x] 2026-11-30 (Supabase check green on the merge commit; `/api/chat` answered 401, not 500): Right after the merge: Supabase → Database → Migrations shows
      `20261121020000_cover_generation_rpc` as applied. If it has not, every `makeCover`
      fails (the designed cover stays and the agent says so) but nothing else breaks.
- [x] 2026-12-02 (audit): signed out, the call returns 42501 "permission denied for function
      reserve_cover_generation". Signed in is the same revoke (`from public, anon,
      authenticated`, migration `20261121020000`, line 44), so it was not repeated.
      The original item: right after the merge, in the site's DevTools console with the publishable key, signed
      out and then signed in: `POST /rest/v1/rpc/reserve_cover_generation` with
      `{"p_meditation":"<any meditation id>"}` returns 42501 both times, and that
      meditation's cover count does not change.
- [x] 2026-11-30: On the iPhone: make a new meditation in the studio. "Making a cover" shows in the chat
      after the details, the canvas (open the sheet) shows the new photo beside the title
      within about 10 seconds, and after the audio the meditation's page and Library row
      show it. Then ask for a different cover ("make the cover a misty pine forest"): it
      changes. A fourth request is refused in a sentence.
- [x] 2026-12-02 (not needed): covers appeared in production on 2026-11-30, and 19 of 19
      public meditations have one. Kept for when they stop:
      if covers never appear in production (every new meditation keeps its designed cover,
      and the agent says the cover could not be made): Vercel → Logs, filter `[cover]`. A
      `GatewayAuthenticationError` means the function gets no Gateway auth: enable OIDC
      Federation for the project (Settings → Security), or set `AI_GATEWAY_API_KEY` in
      Production, then redeploy.
- [ ] Vercel → AI Gateway → Usage: one image request per cover, and a failed one only when
      the agent reported a failure. Note the per-image price there for the paid-credits item.
- [ ] A week after the merge: Supabase → Usage → Egress and Cached Egress. Covers now load
      straight from Storage: a row or tile up to 128px loads the thumbnail (about 5 KB), a
      larger card the full image (40–180 KB in local tests: a misty lake 40 KB, a pine forest 177 KB);
      browsers keep both for a year. PR 3 adds the 512px middle size for the Discover
      cards (below).

### Generated covers: the per-user daily cap (ZEN-25)

Merging applies `20261202000000_cover_daily_cap.sql` to production: a service-role-only
`cover_generation_events` ledger, and `reserve_cover_generation` recreated with a
`p_daily_cap` argument (default 10). Each account may now make **10 covers per rolling
24 hours** across all its meditations, on top of 3 per meditation; a failed cover is
given back. Set `PER_USER_DAILY_COVER_LIMIT` in Vercel to change it (unset means 10);
accounts in `QUOTA_EXEMPT_USER_IDS` skip it. At the cap the agent says in a sentence that
today's covers are made and the meditation keeps its cover for now.

- [x] 2026-12-04 (applied; the one-cover check is part of item 1 of "Before signups open"): Supabase → Database → Migrations shows
      `20261202000000_cover_daily_cap` as applied. Production's REST schema has
      `cover_generation_events` and `reserve_cover_generation(p_meditation, p_daily_cap)`. Until it has, the new code's call passes
      `p_daily_cap` to a function that does not take it, so every `makeCover` fails (the
      designed cover stays and the agent says so) but nothing else breaks. Then make one
      cover in the studio and check it appears.

### Generated covers: the backfill (cover art PR 3)

PR 3 has no migration. Every cover stored from now on has a 512px middle size, which the
Discover and landing-page cards load instead of the full image (in a local run of 24 covers: thumbnail
9 KB, middle 27 KB, full 85 KB on average). A cover the studio made before PR 3 has no
middle size; its cards try it, get a 404, and load the full image as before. It also
changes the style line every cover is generated with: the old one opened "Square cover
image for a guided meditation app.", and FLUX drew about one cover in three as a rounded
app icon on white, whose corners showed as white slivers in a card.

- [x] 2026-11-30: After the merge, on the iPhone: make a meditation in the studio; its cover fills the
      square to the corners, with no white around the picture.
- [x] 2026-11-30 (all 19 with `--all`, reviewed by the operator before commit; 2–5 regenerated with distinct subjects, #9 replaced with the monk, #15 illustrated): Backfill production's public meditations, from the repo on the Mac, **when nobody
      is in the studio**: the backfill uses four of the Gateway's five image requests a
      minute, and a studio cover made meanwhile may fail. Nothing reaches production
      until the commit step, and the script prints the project it targets (and where
      its URL and key came from) first: check that line every time.
      1. Gateway auth: `vercel -Q "$HOME/.vercel-personal" env pull .superpowers/gw.env
         --environment development --yes`, then `set -a; source .superpowers/gw.env; set +a`
         (it holds only `VERCEL_OIDC_TOKEN`, good for about 12 hours).
      2. The production service-role key (Supabase → Project Settings → API), typed
         without echo so it never lands in the shell history: `read -rs SRK` and paste it.
         Never put the key itself on a command line, and never in `.env.local`.
      3. Generate: `NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
         SUPABASE_SERVICE_ROLE_KEY="$SRK" STUDIO_MODEL=claude-sonnet-5-5 npx tsx
         scripts/backfill-covers.ts --out .superpowers/cover-backfill-prod`. (Or keep the
         URL and key in a file outside the repo, e.g. `~/.config/zenerate/prod.env`, and
         pass `--env-file ~/.config/zenerate/prod.env` instead.) It sends one image
         request every 15 seconds, so 50 meditations take about 13 minutes. A cover that
         fails is listed; run the same command again for it.
      4. Review: `open .superpowers/cover-backfill-prod/index.html`. Delete the image file
         of every cover you do not want (look hardest at any marked "White corners"), and
         run step 3 again to make new ones for them. Repeat until every cover is one you
         want.
      5. Commit, the same command with `--commit --confirm-target <ref>.supabase.co`
         added. A meditation that got a cover from the studio since generation keeps it
         ("skipped: a cover appeared since generation"); a second commit changes nothing.
      6. `unset SRK`. Signed out, `/discover` shows the photos; on a phone too.
- [x] 2026-11-30 (yes: `--all`): Decide whether private meditations get backfilled covers too (`--all` in step 2).
      Each one's title, description and tags go to Anthropic for the subject, as they do
      for a meditation made in the studio.

### Generated covers: styles, people and variety

No migration. Covers now come in two styles: a photograph (unchanged) or a storybook
illustration, which the studio and the backfill choose for a children's meditation. A
person may be the subject when the meditation is about something a person does, and the
backfill lists the subjects it has already used so covers stop converging on one scene.

- [x] 2026-11-30: After the merge, on the iPhone: ask the studio for a bedtime meditation for a child;
      its cover is a soft illustration. Ask for one before a race or a recital; a person
      may appear, seen from behind, in silhouette or at a distance.
- [x] 2026-11-30 (2–5 regenerated 2026-11-21): Optional: regenerate the backfilled covers that converged ("misty forest in golden
      light") with `--ids <a,b,…> --replace` (steps 3–5 above). Each request lists the
      subjects already in that review folder, so reuse the production folder.
      `--style photograph|illustration` fixes the style when Claude's choice is wrong.
      Swapping a reviewed image for one already committed now commits again with
      `--ids <id> --replace`; before, that commit was skipped.

### When a report arrives (53)

A Report link mails `privacy@` with the meditation's title and URL. If it breaks the terms,
unlist it in the Supabase SQL editor (production), using the id at the end of the URL:

```sql
update public.meditations set is_public = false, is_featured = false where id = '…';
```

It leaves `/discover` and its page at once; the sitemap drops it within the hour. The owner
can make it public again from the "…" menu, so email them, and delete the meditation or the
account (`/terms`, "Be decent") if it comes back.

**A profile photo.** Photos are checked automatically at upload, but a check can miss. To
take one down, find the user id (Supabase → Authentication → Users, by email, or from the
photo's URL: `…/storage/v1/object/public/avatars/<user id>/<file>`), then in the SQL editor
(production):

```sql
-- Clear the photo; it stops showing at once. Note the old URL first.
select avatar_url from public.user_profiles where id = '<user id>';
update public.user_profiles set avatar_url = null where id = '<user id>';
```

Then delete the file: Supabase → Storage → `avatars` → the folder named with the user id →
select the file → Delete. (From a terminal with the service-role key instead:
`curl -X DELETE "$URL/storage/v1/object/avatars/<user id>/<file>" -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE"`.)
Browser and CDN caches may show the old file briefly. The user can upload another photo,
which is checked again; if it comes back, delete the account (`/terms`, "Be decent").

- [ ] After the avatar upload PR merges (its migration deploys with it): Supabase → Storage
      shows an `avatars` bucket, public, 1 MB limit, `image/webp` and `image/jpeg` allowed.
      Since the photo moderation PR (20261205000000) there are **no** `avatars: owner …`
      policies on `storage.objects`: the server writes every photo with the service role. After the iPhone check in section 4, the bucket holds one file in your user's
      folder (the replaced and removed ones are gone). Signed out, listing the bucket root
      returns nothing (local Storage did; production's may be a newer version). With the
      project URL and the anon key from Supabase → Settings → API:
      `curl -s -X POST "$URL/storage/v1/object/list/avatars" -H "apikey: $ANON" -H "Authorization: Bearer $ANON" -H "Content-Type: application/json" -d '{"prefix":""}'`
      prints `[]`. 2026-12-02 (audit): it prints `[]`. 2026-12-04: the bucket's settings
      match (public, 1048576 bytes, `image/webp` and `image/jpeg`); that no policies remain
      after the moderation PR is a dashboard look (Storage → Policies), and does not block
      signups.

- [ ] Voice input (ZEN-45, PR #209; its migration deploys with it). On the phone in Safari
      and on a laptop in Chrome (Firefox too, if it is to hand): open Create, press the
      microphone, allow access, say a request, press stop. After a second or two the words
      appear in the field after anything typed, and nothing sends until you press send. Then
      Vercel → AI Gateway → Logs shows the `openai/gpt-4o-mini-transcribe` request. The
      daily caps default to 60 a user and 3000 in all (`PER_USER_DAILY_TRANSCRIPTIONS`,
      `MAX_GLOBAL_DAILY_TRANSCRIPTIONS`); nothing needs setting in Vercel.

## 6. Backups

- [x] 2026-11-16: Confirm the keepalive cron in Vercel's cron log, and take one production dump with the
      backup runbook (10). 2026-10-30: the route answers 401 without its secret, as it
      should; the cron log needs the dashboard. 2026-11-08: `vercel crons ls` shows the job
      registered (`/api/cron/keepalive`, `0 7 * * *`); the Hobby plan keeps runtime logs for
      30 minutes, so the run history is only in Project → Settings → Cron Jobs.
      2026-11-16: the first production dump is taken and verified (`zenerate-2026-11-16.sql`,
      477 KB): restored with 0 unexpected errors, 17 meditations all with scripts, 16 of
      them public as production shows signed out, 1 account. From now on it is weekly
      with `./scripts/backup.sh`, which dumps and verifies in one command (runbook "Taking
      a backup"). The cron too, 2026-11-16: Vercel moved cron jobs out of Settings (the old
      URL redirects to an empty Schedules page). The run history is in Observability →
      `/api/cron/keepalive`: the scheduled run fired at 07:15–07:20 UTC (Hobby fires within
      the hour), returned 2XX and called Supabase. Crons have been on since 2026-09-30
      (`vercel api /v9/projects/zenerate`), and a manual `vercel crons run
      /api/cron/keepalive` showed up there too.
- [x] 2026-11-16: Install the 30-day prune once, on every machine that holds dumps, passing the
      off-site folder if it is a synced folder on this Mac:
      `./scripts/schedule-backup-prune.sh "$HOME/Library/CloudStorage/<drive>/zenerate"`.
      Then check `launchctl print gui/$(id -u)/com.zeneratestudio.backup-prune` shows exit
      code 0 and `~/backups/zenerate/prune.log` is empty (52). Any dump already older than
      29 days is deleted on the first run. 2026-10-30: not installed on this Mac yet, and
      `~/backups/zenerate/` does not exist. 2026-11-16: installed with the iCloud folder
      (`~/Library/Mobile Documents/com~apple~CloudDocs/zenerate-backups`); the local folder
      prunes and is excluded from Time Machine, but the first run exited 1 with
      `Operation not permitted` on the iCloud folder. macOS blocks the background job there
      until `/usr/bin/find` has Full Disk Access (System Settings → Privacy & Security).
      Reinstalled the same day for the local folder only: exit code 0, `prune.log` empty.
- [x] 2026-11-16: Decide the off-site copy: none. Dumps stay on this Mac's disk until the
      move to Supabase Pro (section 8) makes the manual backups unnecessary. The iCloud copy
      made that morning was removed and sits in iCloud's Recently Deleted until about
      2026-12-16. Copies anywhere else need the job too (52).
- [x] 2026-11-16: From now on, each time you delete an account, `touch
      ~/backups/zenerate/deletions/<user-id>`. A restore re-deletes those accounts; one
      without a record comes back (52, runbook "Deletion records"). Agreed; the whole
      procedure for a deletion request is `docs/runbooks/account-deletion.md`.

## 7. Optional

- [x] 2026-11-16: skipped. The ElevenLabs Sound Effects permission only serves generating
      ambience candidates (44); the app never calls it.
- [x] 2026-10-30: every `.env.local` on this Mac (the primary checkout and the one remaining
      worktree) names the live snapshot `snap_wDa4k6VWCQ7LakGT4mLq9kTAiWp8`.

## 8. Open signups (task 38)

- [x] 2026-11-16: everything above is ticked, and ship tasks 48–60 are merged. The one open
      item above doesn't block: Sentry's first real report arrives with the first real
      error. Task 37 closed thin by choice: Sleep and Morning have one public meditation
      each (`tasks/ship/37-house-meditations.md`).
- [x] 2026-10-30: ship task 58 (launch security fixes) merged (PR #107) and its signed-out
      production checks pass; the signed-in checks and one live render are in section 5.
- [x] 2026-10-31: free tier decided for launch (`tasks/post-ship/paid-tier.md`): free with
      the current caps and no billing yet; open to 20–30 accounts, measure for a month,
      then price. The daily chat ceiling's code default is now 30 turns (was 200).
- [x] 2026-11-08: `PER_USER_DAILY_CHAT_MESSAGES` is not set in Vercel, Production or Preview,
      so the code default of 30 applies (ship 29 said to set it only to override the default).
- [ ] Supabase → Reports: write down the storage and egress figures on the day signups open.
      Until 2026-11-16 every meditation page view downloaded the whole audio file (22 MB
      for 15 minutes), so the free plan's 5 GB was about 230 views a month. Since task 60 a
      view without play is about 90 KB and the audio streams on play, so egress follows
      listening, a file per full listen (`tasks/ship/60-audio-egress.md`). The backfill that
      day spent 0.39 GB of this cycle's remainder. 2026-11-16 baseline, before launch, from
      Organization → Usage (cycle 30 Oct–30 Nov, all of it the operator's own seeding and
      testing, 1 monthly active user): egress 2.887 / 5 GB (58%), storage 0.351 / 1 GB
      (35%), database 0.029 / 0.5 GB. That leaves about 95 views of a 15-minute meditation
      this cycle and about 29 more 15-minute files in storage, which does not reset, so
      **go-live waits for the 30 Nov reset**. Record the figures again on that day.
- [x] 2026-11-06: Supabase → Authentication → Rate Limits: raise **emails per hour** from 25 to about
      100. Every email sign-in now sends a code (57), so 25 an hour runs out on a busy day.
      Check Resend's plan limits too: the free plan allows 100 a day and 3,000 a month.
- [x] 2026-12-02 (audit): the Gateway's `/v1/credits` shows a balance of $17.26 with $7.76
      used, $25 in all, more than the free tier's $5, so credits were bought. That
      balance is now the only bound on cover spend (see the caps note in the audit PR).
      The original item: Vercel → AI Gateway: move to paid credits before signups open (cover art PR 2). The
      free tier allows 5 image requests a minute and $5 a month, so a burst of new
      meditations drops covers: each gets the designed cover, and the agent retries once
      on that chat's next message.
- [ ] Supabase → Auth → enable signups. (2026-12-04: still off, `"disable_signup": true`.)

## 9. After signups open

- [ ] Once sign-ups arrive, move to Supabase Pro ($25/mo): daily automated backups, and no
      7-day pause. 2026-11-16: waiting to see whether sign-ups come; until then the weekly
      `./scripts/backup.sh` and the keepalive cron carry on. Then follow the runbook's "Why
      this is manual": check the backup retention is 30 days or less (or change
      `/privacy`), move the deletion records, delete the old dumps, and retire the
      keepalive cron, the prune job and the manual backups. If storage reaches about 0.8 GB
      before sign-ups justify Pro, `tasks/post-ship/audio-storage-r2.md` is the free
      alternative: audio moves to Cloudflare R2.
- [ ] Ratings prompt (card ZEN-6, post-ship): send the Insight Timer end-of-session
      rating screenshots if you want the prompt restyled after them. Until then it follows
      DESIGN.md; a restyle touches only `src/components/rating-prompt.tsx` and
      `src/components/star-rating.tsx`. Detail in `tasks/post-ship/meditation-ratings.md`.

## Done

- 2026-10-30: pre-launch audit's production checks, as `anon` with the public key: every
  private table (chats, messages, drafts, versions, plays, favorites, collections, events)
  and the audio bucket refuse; public rows carry no prompt text and no audio URL; the
  sitemap lists exactly the 14 public meditations; signups are off and email confirmation
  is on. Code findings are ship task 58.
- 2026-10-22: studio agent switched to `claude-sonnet-5-5` (`STUDIO_MODEL` in Vercel Production and Preview), after reading the comparison scripts (47).
- 2026-10-22: ambience snapshot live and verified by ear in production (40, 44).
- 2026-10-21: operator data wiped (28); `QUOTA_EXEMPT_USER_IDS` set (31);
  `NEXT_PUBLIC_SITE_URL` set (09); auth email templates pasted (08); Mac Now Playing (25).
