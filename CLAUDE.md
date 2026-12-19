# Zenerate

AI-powered meditation script and audio generation platform.

## Stack

- **Next.js 16** — App Router, TypeScript, Tailwind CSS v4, shadcn/ui (amethyst-haze theme)
- **Supabase** — Postgres, Auth (email/password), Storage
- **AI SDK 7** + **Vercel AI Gateway** — the studio chat agent (streaming, tools) and cover images go through the Gateway (`gateway` from `ai`), with Claude billed to the operator's Anthropic key (BYOK). Locally it needs `AI_GATEWAY_API_KEY` or a pulled `VERCEL_OIDC_TOKEN` (`.env.example`); the measurement scripts other than `measure-studio-rewrites.ts` and `eval-studio.ts` call `@ai-sdk/anthropic` directly with `ANTHROPIC_API_KEY`.
  The model is set by `STUDIO_MODEL` (`src/lib/chat/model.ts`) as a Gateway id; production runs `claude-sonnet-5-5`, which maps to `anthropic/claude-sonnet-5.5`. Before changing `STUDIO_MODEL`, run the studio evals, `scripts/eval-studio.ts` (`--models a,b,...`), and switch only to a model that passes every hard check on every brief; `scripts/measure-studio-rewrites.ts` (task 47) is the per-turn wire and rewrite detail behind them.
- **Vercel Workflow** + **Vercel Sandbox** — durable orchestration and ephemeral FFmpeg compute
- **ElevenLabs** — text-to-speech
- **wavesurfer.js** — audio player with waveform

See `docs/architecture.md` for how the audio pipeline works end-to-end.

## Worktrees

Orca copies the ignored paths listed in `.worktreeinclude` (`.env.local`, `.vercel`) from
the primary checkout when it creates a worktree, so a new worktree can run immediately.

Two limits: it applies **at creation time only** and does not backfill existing worktrees,
and the copies are **independent** — rotating a key in the primary checkout leaves every
worktree stale. A stale or missing `SUPABASE_SERVICE_ROLE_KEY` surfaces as
`permission denied` or a thrown service-role client, which reads as an application bug
rather than a configuration one. Resync worktrees after rotating a secret.

## Local Dev

```bash
npm install
cp .env.example .env.local    # fill in keys
supabase start                # requires Docker
supabase db reset             # applies migrations + seed data — LOCAL ONLY, destroys all data
npm run dev
```

> **Never run `supabase db reset` against a linked production project.** It drops all data and applies `supabase/seed.sql`, which creates test accounts with a known password. Production migrations deploy through the **Supabase GitHub integration on every push to `main`**, so merging a migration applies it; there is no manual push step, and anything that must happen before a migration reaches production has to happen before its PR merges. If you ever run `supabase db push` by hand, never pass `--include-seed` against a linked production project, or it will apply this same file.

Seeded test users: `alice@example.com` / `bob@example.com` — password `password123`.

## Where Things Live

| Path | Purpose |
|---|---|
| `src/app/(app)/` | In-app routes. `discover`, `meditation/[id]` are public; `(authed)/` holds library (and its places: favorites, bookmarks, meditations, collections), create, collections/[id], account |
| `src/app/(auth)/` | Login + auth callbacks |
| `src/app/api/chat/` | Studio chat agent — persisted chat, tools, daily message ceiling |
| `src/app/api/transcribe/` | Studio voice input — a recorded clip to text through the Gateway (`src/lib/speech/`), daily caps |
| `src/app/api/audio/generate/` | Audio pipeline trigger — validates, kicks off workflow |
| `src/proxy.ts` | Supabase session refresh (Next loads it only from the root or `src/`) |
| `src/lib/audio/` | Audio pipeline — `workflow.ts`, `generate-audio.ts`, `storage.ts` |
| `src/lib/meditation/` | Parser, types, tag vocabulary, server actions |
| `src/lib/ai/` | System prompts + the daily chat ceiling |
| `src/lib/profile/` | User profiles: PATCH validation (kept in step with the `user_profiles` checks), author lookups for public meditations, the profile photo moderation check (`moderation.ts`, used by `/api/profile/avatar`) |
| `src/lib/chat/` | Studio tools (`writeScript`, `setDetails`, `offerAudio`), chat persistence, chat server actions |
| `src/lib/supabase/` | Client factories (server, browser, service-role) |
| `src/lib/sentry/` | Error-tracking options shared by `src/instrumentation.ts` and `src/instrumentation-client.ts`; what reports may carry |
| `src/components/` | UI components |
| `supabase/migrations/` | SQL migrations |
| `supabase/seed.sql` | Seed data (test users, meditations, collections) |
| `scripts/` | Snapshot builder, audio integration test, studio evals (`eval-studio.ts`, replay in `scripts/lib/`) |

## Conventions

- **Route groups** — `(app)` renders for anyone; `(app)/(authed)` redirects signed-out visitors, and its `layout.tsx` is the only auth gate. A page signed-out visitors can reach reads as the `anon` role, which needs a table `GRANT` as well as an RLS policy — local grants `anon` everything, so only production catches a missing one.
- **Server actions** live in `src/lib/*/actions.ts`, called from client components for mutations.
- **Status state machine** — meditations move `script_ready` → `processing_audio` → `completed` / `failed`. `audio-section.tsx` switches UI on this. A revision made after the audio exists is a **draft** in the owner-only `meditation_drafts` table with its own render state; rendering it never changes the meditation's status, so a public page keeps playing the current version until the draft is promoted (see `docs/architecture.md`).
- **Public vs private** — `meditations.is_public` + RLS policies enforce visibility.
- **Supabase clients** — use `createClient()` from the right factory: `server.ts` in server components / route handlers, `browser.ts` in client components, `service-role.ts` only in trusted server code that needs to bypass RLS.

## Sandbox Snapshot — Critical Gotcha

`src/lib/audio/generate-audio.ts` **and everything it imports** (currently `clip-check.ts`, `loudness.ts`, `mix.ts`, `peaks.ts` and `stitching.ts`) are **baked into the sandbox snapshot**, as are the sound effects in `scripts/sound-effects.ts` and the ambient beds in `scripts/ambient-beds.ts`. Without a rebuilt snapshot and a redeployed `AUDIO_SANDBOX_SNAPSHOT_ID`, an edit to any of them has zero effect on what runs. The `audio-pipeline` skill in `.claude/skills/` has the full loop.

## Workflow Package — Keep It On the Current Major

Vercel's Workflow backend refuses to start runs from a package major it has retired
(`HTTP 426: This Workflow 4.x beta release is no longer supported for starting new
runs`). Local dev keeps working because the local world never talks to that backend, so
the only symptom is production audio generation failing at start. Check
`npm view workflow dist-tags` when touching the audio pipeline, and upgrade before a
launch. The trigger route reverts the meditation and refunds the slot when a start fails.

## Design System

`DESIGN.md` at the repo root is the design contract, and `PRODUCT.md` the product record; the Impeccable tooling reads both. The `zenerate-design` skill in `.claude/skills/` is the working procedure for any change a visitor sees, including the verification order (dark first, then light, then phone width).

## Pre-Ship Work

Tracked in `tasks/ship/` — see `tasks/ship/README.md` for the full checklist. Phases 4–6
replace the create wizard and script editor with a chat studio, rebuild `/discover`, seed
it, then open signups; their spec is
`docs/superpowers/specs/2026-10-20-agentic-studio-design.md`. Signups stay closed until
Phase 6 is done.
Post-ship ideas live in `tasks/post-ship/`. Anything only the operator can do (a phone, a dashboard, an account) goes in `tasks/OPERATOR-TODO.md`. Keep it current when a task leaves an operator item.

<!-- andon:start -->
This repository keeps what it has learned in `.andon/`: one memory entry a file under `memory/<kind>/`, longer notes under `knowledge/`, plans under `plans/` (`.andon/README.md` says how).
Those entries are the repository's memory: Andon puts the relevant ones and the project's plan in a run's prompt; read the rest yourself, and record something by adding a file there, never by editing an entry in place.
`andon memory show` prints the live set (accepted entries, their chains resolved) from this directory, with no board needed.
<!-- andon:end -->
