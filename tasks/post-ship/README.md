# Post-Ship Tasks

Work that's out of scope for initial ship but tracked for the next cycle. No ordering — prioritize based on user feedback and usage data once the app is live.

## Next up: scoped for a future session (2026-10-22)

The operator's candidates for after launch, each scoped with decisions to make. Nothing
has started. **The paid-tier decision for launch was made 2026-10-31**: free with the current
caps and no billing yet; the task file holds the cost model and what to measure.

| Task | The question it answers |
|---|---|
| [Paid tier](./paid-tier.md) | **Decided for launch (2026-10-31):** free with the current caps and no billing yet; open to 20–30 accounts, measure a month, then price. Holds the per-meditation cost model (about $0.30) and where each free plan runs out |
| [User profiles](./user-profiles.md) | Let people who publish show who they are: name, a short bio, their public meditations; plus an `/account` page |
| [Google / Apple sign-in](./google-apple-auth.md) | Yes, Supabase supports both. **Google moved to ship 57** (2026-10-24) with an emailed code; Apple ($99/year) stays here |
| [Remember preferences](./agent-user-memory.md) | "Brittney again, or change it up?" The audio card preselects the last voice and bed, and the agent gets a short summary of recent choices. Derived from existing `settings`, so no new table for the first slice |

## Everything else

| Task | Summary |
|---|---|
| [User profiles](./user-profiles.md) | Public author surface for `/discover`; private settings/quota home |
| [Paid tier](./paid-tier.md) | Stripe integration, tiered quotas, custom voice upload |
| [Google / Apple auth](./google-apple-auth.md) | OAuth providers via Supabase. **Google moved to ship 57** (2026-10-24); Apple stays here |
| [Admin dashboard](./admin-dashboard.md) | User + usage + cost visibility for the operator |
| [Public content moderation](./public-content-moderation.md) | Report, review, flag for `/discover`. **A minimal Report link moved to ship 53** (2026-10-23); the queue stays here |
| [Analytics](./analytics.md) | Usage + conversion funnel tracking |
| [Backup retention](./backup-retention.md) | **Moved to ship 52** (2026-10-23). Prune dumps past 30 days, as `/privacy` promises; re-apply deletions after a restore |
| [Account deletion](./account-deletion.md) | Self-serve delete, including the audio files storage does not cascade |
| [Chat deletion](./chat-deletion.md) | **Done 2026-11-20 (ZEN-4).** The owner deletes a chat from the studio or `/account` |
| [Audio storage on R2](./audio-storage-r2.md) | Move generated MP3s to Cloudflare R2 (10 GB free, free egress) if Supabase's 1 GB fills before sign-ups justify Pro. Trigger: storage at about 0.8 GB, or ElevenLabs past Starter |
| [Error tracking](./error-tracking.md) | **Moved to ship 51** (2026-10-23). Sentry or similar for production visibility |
| [AI gateway](./ai-gateway.md) | Route model calls through Vercel AI Gateway for token/cost/latency visibility. **2026-11-21:** move the studio agent onto it with the operator's own Anthropic key, and compare other models on whole studio conversations. **2026-11-30:** studio chat routed through it (ZEN-16); BYOK, the live check and evals left |
| [Agent user memory](./agent-user-memory.md) | Remember user preferences across generations. Unblocked by the chat agent (ship 29) |
| [Generated cover art](./generated-cover-art.md) | Per-meditation artwork replacing the designed covers from ship task 35. **Designed 2026-11-21** (`docs/superpowers/specs/2026-11-21-generated-cover-art-design.md`); custom uploads still open |
| [Image moderation](./image-moderation.md) | Check uploaded images (profile photos now, custom covers later) before they are stored; an upload quota; report and takedown. Before signups open |
| [Breath cues](./breath-cues.md) | An audible in-breath and out-breath after breathing instructions, sized by a `*[BREATH: in 4]*` marker so any rhythm works; samples first, since the risk is how it sounds (2026-10-25) |
| [Stale audio run recovery](./stale-audio-run-recovery.md) | Unstick `processing_audio` rows whose workflow run died before `markFailed`; ask the run's status, refund the slot, offer the free retry |
| [Bookmarks](./bookmarks.md) | **Done 2026-11-20: backend ZEN-7, UI ZEN-8; on the meditation page only since ZEN-12.** "Save for later" on a public meditation, separate from favorites: private, counts toward nothing, listed newest first |
| [Meditation ratings](./meditation-ratings.md) | Five stars at the end of a session on a public meditation, from signed-in listeners who are not the owner; shown on Discover cards and folded into Popular once a meditation has enough of them (2026-10-31) |
| [Audio egress](../ship/60-audio-egress.md) | **Moved to ship 60** (2026-11-16). Every meditation page view downloaded the whole audio file before play (22 MB for 15 minutes), and Supabase Free allows 5 GB a month. Precomputed waveform peaks so the player streams, then a lower bitrate |
| [Your own voice](./own-voice.md) | Record two minutes in the app and narrate your own meditations in your voice (ElevenLabs instant clone); the reason for a higher paid tier. Live recording with a spoken consent line, own meditations only at first; the ElevenLabs plan's voice slots are the constraint (2026-11-02) |
| [Narration on ElevenLabs v3](./elevenlabs-v3.md) | Try the more expressive `eleven_v3` model. It drops the break tags count runs rely on (#162), so it needs its own listening round against today's v2 narration before any switch (2026-11-23) |
| [Security follow-ups](./security-followups.md) | The low findings of the pre-signup security review (ZEN-37, 2026-12-04): owner-column reads on public meditations, edits after publish, length limits, play-row growth, free retries and the global cap, a full CSP (2026-12-04) |

## Promoted or dropped (2026-10-20)

The agentic studio spec (`docs/superpowers/specs/2026-10-20-agentic-studio-design.md`)
moved three items out of this folder:

- **Conversational script refinement** is now the studio itself, ship tasks 27–32.
- **Tags and filters** is now ship tasks 28, 29 (vocabulary), 33 and 36.
- **Form-based script editor** is dropped. Editing happens by conversation, and the
  only hand-edit left is title, description and tags (ship 33).

See `docs/ui-roadmap.md` for additional UX-focused improvements, and
`docs/superpowers/specs/2026-09-11-go-live-design.md` for what was deliberately
deferred here at launch — notably offline playback and web push, which both need a
service worker and are unlocked by the PWA work in `tasks/ship/24`.

## Tracked as GitHub issues

Smaller findings from the Phase 0 security work live as issues rather than task files —
each is a single contained change, not a project:

| Issue | Summary |
|---|---|
| [#2](https://github.com/keenanberry/zenerate/issues/2) | Advisory lock collision between audio and script quota reservations |
| [#3](https://github.com/keenanberry/zenerate/issues/3) | Drop the retained `meditations.audio_url` column |
| [#4](https://github.com/keenanberry/zenerate/issues/4) | ~~ESLint import restriction bypassed by relative paths~~ — **closed** by PR #9 (tracked as 18c) |
| [#5](https://github.com/keenanberry/zenerate/issues/5) | Script quota slot burned when the Anthropic call fails. **Moot once ship task 29 lands**: it retires the monthly script quota, so close #5 with that PR |
| [#6](https://github.com/keenanberry/zenerate/issues/6) | Extract `readPositiveInt` into a shared module |
| [#7](https://github.com/keenanberry/zenerate/issues/7) | Mid-file import in `src/lib/audio/quota.ts` |
| [#19](https://github.com/keenanberry/zenerate/issues/19) | Evaluate `claude-sonnet-5-5` (released 2026-09-28, after the task 18 swap). Also folds in task 18's never-run 3×3 comparison. Now measured on real chats as part of ship task 29 |

> The #3/#4 rows were swapped in an earlier revision of this table — #4 is the ESLint rule,
> #3 is the column drop. `tasks/ship/README.md` had the same error and was corrected in PR #9.
