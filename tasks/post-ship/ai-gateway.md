# Route Model Calls Through Vercel AI Gateway

**Status:** Studio chat routed through the Gateway (2026-11-30, ZEN-16). Generated covers
already used it for images (`docs/superpowers/specs/2026-11-21-generated-cover-art-design.md`).

- **Shipped:** `/api/chat` and `scripts/measure-studio-rewrites.ts` call
  `gateway(studioModel())`. Models are Gateway ids (`anthropic/claude-sonnet-5`,
  `anthropic/claude-sonnet-5.5`, `anthropic/claude-haiku-5.5`; Gateway slugs use a dot);
  `STUDIO_MODEL=claude-sonnet-5-5` still works and maps to the Gateway id. Anthropic's
  options (adaptive thinking, low effort, `disableParallelToolUse`, Sonnet 5.5's
  `fallbacks: "default"`) and the system prompt's `cacheControl` travel under
  `providerOptions.anthropic`, which the Gateway provider sends as they are;
  `providerOptions.gateway.only: ["anthropic"]` (from `gatewayRouting()`, `anthropic/*` ids
  only) keeps them off Bedrock and Vertex. The
  `[chat] usage` line adds `gatewayCostUsd`, the sum over the turn's steps of
  `providerMetadata.gateway.cost` (a decimal string per model call). No fallback to
  `ANTHROPIC_API_KEY` in the route (decided); the key stays for the direct scripts.
- **Left:** the operator adds the Anthropic key in the Gateway dashboard (BYOK; until
  then Claude calls bill to Gateway credits, and the free tier may not include these
  models). Then one live run of `measure-studio-rewrites.ts` to confirm thinking, cache
  reads and the Sonnet 5.5 refusal fallback reach Anthropic (only offline checks so
  far). Evals (below) are the next task; `gatewayModelId()` in `src/lib/chat/model.ts`
  already accepts any `provider/model` for them.

**Priority:** Post-ship
**Related:** [Analytics](./analytics.md), [Error tracking](./error-tracking.md), [Admin dashboard](./admin-dashboard.md)

## What changed (2026-11-21)

The operator's angle now: move the **studio chat agent** (`src/app/api/chat/`,
`STUDIO_MODEL` in `src/lib/chat/model.ts`) onto the Gateway, keeping their own Anthropic
key, and use it to **compare other models for script writing**.

- **Bring your own key.** The Anthropic key is added in the Gateway dashboard, so Claude
  calls bill to it while the Gateway adds per-request logging (tokens, latency, cost,
  errors): the visibility gap this task was written for. Decide whether
  `ANTHROPIC_API_KEY` stays in project env as a fallback.
- **Model comparison.** On the Gateway a model is a string (`anthropic/claude-sonnet-5-5`,
  `openai/...`, `google/...`). Extend `scripts/measure-studio-rewrites.ts` (task 47) to
  take Gateway model ids and score **whole studio conversations**, not only script
  quality: the studio leans on tool calls (`writeScript`, `setDetails`, `offerAudio`,
  `makeCover`) and on Anthropic prompt caching, which other models handle differently.
- **Tier.** The free tier is $5 of credit a month, limited to "free tier eligible" models
  and lower per-model rate limits (5 image requests a minute was observed). Buying
  credits moves the team to the paid tier and the monthly free credit stops. Cover
  generation needs paid credits before signups open anyway, so decide both together.
- **Auth.** Vercel deployments get an OIDC token automatically; local dev uses
  `vercel env pull` (`VERCEL_OIDC_TOKEN`, about 12h) or an `AI_GATEWAY_API_KEY`.

## Evals (operator, 2026-11-23)

The point of moving the studio agent onto the Gateway is also to **find the cheapest model
that still writes good meditations**, with numbers rather than impressions. Scope agreed in
conversation, not yet designed (start with a short brainstorm on how much script quality
the operator would trade for cost):

- **A fixed brief set** run through the real studio tools headless, one conversation each:
  a sleep meditation with a 10-to-1 countdown, box breathing, 4-7-8 breathing, a 60-minute
  practice (long SILENCE budget), a body scan, a kids' bedtime meditation, and a revision
  turn ("make it shorter", "add a countdown").
- **Automatic scores per run**, most of which already exist as code:
  - length against the target (`reviewScript` / `LENGTH_TOLERANCE` in `src/lib/chat/tools.ts`);
  - pacing: `findPacingIssues` (`src/lib/meditation/pacing.ts`, #161) on the first draft;
    `scripts/measure-pacing.ts` already does this for six briefs (Sonnet 5.5 went 3/6 to
    6/6 with the #161 prompt);
  - valid markup (the parser's malformed-marker count);
  - tool use: `writeScript` then `setDetails` then `makeCover` in the first turn, no extra
    rewrites past the one-per-turn budget (task 41), no `offerAudio` unless asked;
  - cost, tokens and latency per run from the Gateway's logs;
  - optionally an LLM judge for "reads like a calm, natural meditation", kept separate from
    the hard checks.
- **Output:** one table per run of the suite: model × brief, pass/fail per check, cost and
  time, and the cheapest model that passes everything. Run it before any `STUDIO_MODEL`
  change (CLAUDE.md already says to compare before switching).
- **Cost of running it:** script generation only, no audio or images (stub `makeCover` as
  `measure-studio-rewrites.ts` does).
- **Related narration work, not part of this task:** request stitching and count runs in
  the audio pipeline (#162) and the ElevenLabs v3 exploration (`elevenlabs-v3.md`).

### Running the evals (built 2026-11-30, ZEN-17)

```bash
npx tsx scripts/eval-studio.ts \
  --models anthropic/claude-sonnet-5.5,anthropic/claude-haiku-5.5,openai/<model> \
  [--briefs sleep-countdown,revision] [--samples 3] [--judge <gateway model id>] \
  [--out .evals/<name>] [--concurrency 4] > report.md
```

- **Credential:** `AI_GATEWAY_API_KEY` in `.env.local`, or a pulled `VERCEL_OIDC_TOKEN`.
  Without one it stops before calling anything. Every run costs real money: about seven
  conversations per model per sample (the revision brief is three turns).
- **What runs:** each brief as one conversation through the real system prompt and tools
  (`scripts/lib/studio-replay.ts`, shared with `measure-studio-rewrites.ts`), makeCover
  stubbed, no audio, no Supabase writes. Briefs, targets and checks are in
  `scripts/lib/eval-checks.ts`; how each model is called and priced in
  `scripts/lib/eval-models.ts`. Studio models run with production's
  `studioProviderOptions`; any other model gets only portable settings (OpenAI:
  `parallelToolCalls: false`) and `gatewayRouting`.
- **Hard checks** (a model passes only if every run passes all of them): length within
  `LENGTH_TOLERANCE` of each turn's target, revisions against their revised target; no
  `findPacingIssues` in the first draft (count recorded); no malformed markers; turn one
  calls writeScript > setDetails > makeCover, no turn writes more than twice, no
  offerAudio unasked; no API or tool errors; a countdown where the brief asks for one.
- **Cost:** the Gateway's reported cost when above 0; Anthropic on BYOK reports 0, so
  those are token counts at list price (`usageCost`, marked `*`); anything else is
  "unknown", never 0. Tokens and seconds are per run.
- **Judge:** `--judge` scores each final script 1 to 5 for "reads like a calm, natural
  meditation", in its own column, never part of pass/fail.
- **Output:** the markdown table, per-model summary and the cheapest model passing every
  check go to stdout; `results.json`, `report.md` and each final script go to `--out`
  (default `.evals/<timestamp>`, ignored by git).

### First run (2026-12-01)

8 models × 7 briefs × 2 samples, $1.98: [`docs/evals/2026-12-01-first-run.md`](../../docs/evals/2026-12-01-first-run.md).
Nobody passed every run. Sonnet 5.5 (production) passed 13/14; Haiku 5.5 passed 10/14 at
about 1/16 the cost, and most of its misses were `setDetails` tag retries. Production
stays on Sonnet 5.5 until a model passes.

### Second run (2026-12-01, ZEN-19)

After strict studio tools, `setDetails` tags as an enum and tighter breath-count guidance
(#169): 5 models × 7 briefs × 3 samples, $4.63 for the conversations:
[`docs/evals/2026-12-01-second-run.md`](../../docs/evals/2026-12-01-second-run.md).
Sonnet 5.5 went from 13/14 to 21/21, and GPT-6.1 Terra passed 21/21 at about a fifth of
Sonnet's cost. Haiku 5.5 passed 19/21: the tag retries are gone, and two runs went over the
rewrite budget. Gemini 4 Argon still calls `setDetails` alongside `writeScript`; the
installed SDK has no switch to stop it. Gemini 4 Neon passed 20/21 but is slow and costs
2.7× Sonnet. The report recommends Terra as the candidate, but production cannot run it
until `STUDIO_MODELS` and the provider options support it, and a second run confirms it.
`STUDIO_MODEL` stays on Sonnet 5.5 until the operator decides.

## Why it matters

There is currently **no visibility into model usage at all**. `/api/generate` calls
Anthropic directly, and the only record that a generation happened is a row in
`script_generation_events` — which counts calls for quota purposes and knows nothing about
tokens, latency, cost, or failures.

That gap has already bitten. The worst-case cost figures in `quota.ts` are *derived from
`maxOutputTokens`*, not measured, because there is nothing measuring. The quota caps are
sized against an estimate of an estimate. Real per-call token counts would let those
numbers be based on what actually happens.

A gateway also gives failure visibility. Right now an Anthropic outage surfaces as a
generic error to the user and nothing to the operator — and per
[#5](https://github.com/keenanberry/zenerate/issues/5) it silently burns their quota slot
on the way out.

## Scope sketch

- Route `@ai-sdk/anthropic` calls through the Vercel AI Gateway
- Confirm per-request logging: tokens in/out, latency, cost, model, error rate
- Decide whether the gateway's own key management replaces `ANTHROPIC_API_KEY` in project
  env, or sits alongside it
- Feed real token counts back into the `quota.ts` cost derivation, replacing the estimate
- Keep the local path working — `scripts/measure-script-duration.ts` calls the model
  directly on purpose, and should keep doing so

## Key decisions to make

- **Does it cover the audio pipeline too?** ElevenLabs calls happen inside a Vercel Sandbox
  from `generate-audio.ts`, which is baked into the snapshot. Routing those is a separate
  and more awkward question, and that file cannot be changed without a snapshot rebuild.
- **Gateway vs. instrumenting ourselves.** Logging `response.usage` into
  `script_generation_events` would capture tokens and cost with no new dependency, and the
  ledger table already exists. That is a smaller change that solves most of the problem.
  The gateway earns its place if provider failover, caching, or multi-provider routing are
  wanted — not for logging alone.
- **Does it change the cost model?** Worth confirming the gateway's own pricing before
  adopting; the project runs at roughly $8/month and a per-request fee is not nothing at
  that scale.

## Implementation notes

- The AI SDK supports a gateway provider, so the call-site change in
  `src/app/api/generate/route.ts` should be small — but the `providerOptions.anthropic`
  block (adaptive thinking, `effort: "low"`) must survive the move. Verify thinking config
  still applies, since that was deliberate and measurable.
- If a gateway is adopted, re-run `scripts/measure-script-duration.ts` afterwards. It
  bypasses the route deliberately, so it will *not* catch a regression introduced at the
  route layer — that is the point of it, and also its blind spot here.
