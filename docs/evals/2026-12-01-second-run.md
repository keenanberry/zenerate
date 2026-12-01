# Studio model evals: second run (2026-12-01)

**Run:** 5 models × 7 briefs × 3 samples = 105 conversations through AI Gateway, after ZEN-19's changes (#169): strict studio tools, `setDetails` tags as an enum of the vocabulary, and tighter breath-count pacing guidance. The harness is the same as the [first run's](2026-12-01-first-run.md): the real studio prompt and tools, `makeCover` stubbed, Sonnet 5.5 as judge. Concurrency 10, about 9 minutes.

```
npx tsx scripts/eval-studio.ts \
  --models anthropic/claude-sonnet-5.5,anthropic/claude-haiku-5.5,openai/gpt-6.1-terra,google/gemini-4-argon,google/gemini-4-neon \
  --samples 3 --judge anthropic/claude-sonnet-5.5 --concurrency 10
```

`--judge` needs a model id, so it names the first run's judge (Sonnet 5.5). Every model id resolved on the Gateway; none errored.

**Spend:** $4.63 for the conversations. $3.61 of that is Vercel credits (Terra $0.19, Argon $0.82, Neon $2.59); $1.02 is Anthropic BYOK at list price. The judge runs on BYOK too and its cost is not recorded. Two small runs came first (12 conversations before the changes, 5 as a smoke test after), about $0.56 together.

## Result: two models clear the bar

The bar (decided): a model passes only if every hard check passes on every run. The judge is advisory.

| Model | Runs passed (1st → 2nd) | Briefs passed | Cost / conversation | vs Sonnet 5.5 | Judge avg (1st → 2nd) | Mean time | p90 time |
|---|---|---|---|---|---|---|---|
| **Sonnet 5.5** (production) | 13/14 → **21/21** | 7/7 | $0.0459 (was $0.0535) | 1× | 4.57 → 4.57 | 16.6 s | 30.9 s |
| Haiku 5.5 | 10/14 → 19/21 | 5/7 | **$0.0028** (was $0.0033) | 0.06× | 4.36 → 4.33 | **15.1 s** | 24.9 s |
| **GPT-6.1 Terra** (new) | **21/21** | 7/7 | $0.0091 | 0.20× | 4.48 | 19.4 s | 38.8 s |
| Gemini 4 Argon (new) | 10/21 | 1/7 | $0.0392 | 0.85× | 4.48 | 61.1 s | 124.6 s |
| Gemini 4 Neon (new) | 20/21 | 6/7 | $0.1236 | 2.7× | 4.62 | 67.5 s | 117.7 s |

**Cost source:** Anthropic models are token counts at Anthropic list price, because the Gateway reports $0 on BYOK (`usageCost`, marked `*` in the table below). The other three are the cost the Gateway billed. A conversation is one brief: the revision brief has three turns, the others one. Latency is wall-clock seconds per conversation, so the revision brief sets the p90.

Terra, Argon and Neon were not in the first run. The nearest earlier comparisons are GPT-5 mini (10/14, $0.0153, 75.2 s) and Gemini 3 Flash (2/14, $0.0163, 19.5 s).

## Failure kinds

| Model | 1st run | 2nd run |
|---|---|---|
| Sonnet 5.5 | 1 pacing issue (4-7-8 draft) | none |
| Haiku 5.5 | 2 off-vocabulary tag retries (`calm`), 1 pacing issue (4-7-8), 1 extra rewrite | 2 extra rewrites (box breathing, kids' bedtime) |
| GPT-6.1 Terra | – | none |
| Gemini 4 Argon | – | 11 × `setDetails` before `writeScript` ("There is no script yet") |
| Gemini 4 Neon | – | 1 pacing issue (body-scan first draft; the turn's one rewrite fixed it) |

Haiku's two misses are the same shape. The first draft ran far short (1.4 and 1.6 minutes against 5), so `writeScript` asked for one rewrite. Haiku then sent the same script again, which was accepted as written, then wrote a third time at the right length. The final scripts are fine, but the turn made 3 writes against a budget of 2. This is the rewrite budget (task 41), which ZEN-19 did not touch.

## What the changes fixed for Sonnet 5.5 and Haiku 5.5

- **Tag and JSON retries are gone.** There were no `setDetails` errors in any of the 42 Anthropic runs. In the first run this was the most common Anthropic failure (Haiku's `calm` on both kids' bedtime runs; Sonnet 5's broken tag JSON). With strict tools, the model can only generate tags from the enum. Nothing reached the tool's own validation to be rejected.
- **Pacing:** no first-draft pacing issue in 42 Anthropic runs (the first run had 1 of 14 for each model). This is consistent with the tighter guidance, but it is not proof of it. A 12-conversation probe on the old prompt, run before the change, also had no pacing issues on the 4-7-8 and box-breathing briefs, so the first run's misses were rare to begin with.
- **Cost and speed:** about the same. Sonnet is 14% cheaper per conversation; Haiku is 15% cheaper and as fast. Strict tools added no measurable latency.
- **Not fixed:** Haiku's extra rewrite after a short first draft, above.

## Terra, Argon and Neon against Sonnet 5.5

- **GPT-6.1 Terra** passed every hard check on every run, as Sonnet 5.5 did, at about **one fifth the cost** ($0.0091 against $0.0459). It is a little slower: 19.4 s mean against 16.6 s, and a p90 of 38.8 s against 30.9 s. The judge rated it slightly lower (4.48 against 4.57). It is the cheapest model to clear the bar. It honoured `parallelToolCalls: false`: one tool per step on every run.
- **Gemini 4 Argon** writes well (judge 4.48) but failed half its runs. It calls `setDetails` in the same step as `writeScript`, before the meditation exists. The installed `@ai-sdk/gateway` has no option that forces one tool call per step on Google models, and `@ai-sdk/google` is not installed, so the suite cannot ask for one. This is unchanged from Gemini 3 Flash in the first run. It is also slow: 61 s mean, and one conversation took 436 s.
- **Gemini 4 Neon** passed 20/21 with the highest judge score (4.62). It costs 2.7× Sonnet and takes four times as long (67.5 s mean). It does not earn a place on cost or speed.

## Recommendation for `STUDIO_MODEL`

**Keep `STUDIO_MODEL` on Sonnet 5.5 for now. Make GPT-6.1 Terra the candidate to replace it.**

Terra meets the bar on this run at about 20% of Sonnet's cost per conversation. That is roughly $37 saved per 1,000 conversations, with a slightly slower and slightly lower-judged script. Before it can go to production:

1. **The code has to support it.** `studioModel()` accepts only the three Anthropic models in `STUDIO_MODELS`, so setting `STUDIO_MODEL=openai/gpt-6.1-terra` today falls back to the default with a warning. Production would also need Terra's provider options (`parallelToolCalls: false`, in place of `disableParallelToolUse`), its own handling of the "Make the audio" tool narrowing (`narrowsToolsForAudio`), and cost logging from the Gateway rather than Anthropic list prices. It bills Vercel credits, not the BYOK Anthropic key.
2. **Confirm it with a second run.** This is one run of 21 conversations; Sonnet 5.5 missed once in its first 14. Re-run Terra beside Sonnet 5.5 with 3 samples once the code supports it, and read a handful of Terra's scripts by ear.

Haiku 5.5 is still the cheapest option by far, at 6% of Sonnet's cost. It now fails only on the rewrite budget after a short first draft. If that rule changed, for example by rejecting an identical second write, a re-run could show whether Haiku clears the bar. That is a separate change from ZEN-19.

---

## Every run
| model | brief | sample | length | pacing | markup | tools | errors | countdown | pass | judge | cost | seconds |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| anthropic/claude-sonnet-5.5 | sleep-countdown | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0353* | 16.1 |
| anthropic/claude-sonnet-5.5 | sleep-countdown | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.0294* | 12.5 |
| anthropic/claude-sonnet-5.5 | sleep-countdown | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0333* | 15.3 |
| anthropic/claude-sonnet-5.5 | box-breathing | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0267* | 12.4 |
| anthropic/claude-sonnet-5.5 | box-breathing | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0270* | 11.9 |
| anthropic/claude-sonnet-5.5 | box-breathing | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0271* | 12.1 |
| anthropic/claude-sonnet-5.5 | 4-7-8 | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0329* | 14.0 |
| anthropic/claude-sonnet-5.5 | 4-7-8 | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0646* | 23.2 |
| anthropic/claude-sonnet-5.5 | 4-7-8 | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0381* | 15.7 |
| anthropic/claude-sonnet-5.5 | 60-minute | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0328* | 14.9 |
| anthropic/claude-sonnet-5.5 | 60-minute | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0321* | 12.8 |
| anthropic/claude-sonnet-5.5 | 60-minute | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0318* | 12.0 |
| anthropic/claude-sonnet-5.5 | body-scan | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0303* | 12.5 |
| anthropic/claude-sonnet-5.5 | body-scan | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0645* | 21.3 |
| anthropic/claude-sonnet-5.5 | body-scan | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0328* | 13.2 |
| anthropic/claude-sonnet-5.5 | kids-bedtime | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0274* | 11.6 |
| anthropic/claude-sonnet-5.5 | kids-bedtime | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0443* | 15.2 |
| anthropic/claude-sonnet-5.5 | kids-bedtime | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0274* | 10.6 |
| anthropic/claude-sonnet-5.5 | revision | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.1243* | 33.4 |
| anthropic/claude-sonnet-5.5 | revision | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.0859* | 25.4 |
| anthropic/claude-sonnet-5.5 | revision | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.1160* | 32.3 |
| anthropic/claude-haiku-5.5 | sleep-countdown | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0019* | 11.8 |
| anthropic/claude-haiku-5.5 | sleep-countdown | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0019* | 13.2 |
| anthropic/claude-haiku-5.5 | sleep-countdown | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0016* | 10.5 |
| anthropic/claude-haiku-5.5 | box-breathing | 0 | ✓ | ✓ 0 | ✓ | ✗ | ✓ | – | ✗ | 4 | $0.0032* | 15.5 |
| anthropic/claude-haiku-5.5 | box-breathing | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0019* | 12.4 |
| anthropic/claude-haiku-5.5 | box-breathing | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0028* | 15.3 |
| anthropic/claude-haiku-5.5 | 4-7-8 | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0017* | 10.9 |
| anthropic/claude-haiku-5.5 | 4-7-8 | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0032* | 16.6 |
| anthropic/claude-haiku-5.5 | 4-7-8 | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0020* | 12.4 |
| anthropic/claude-haiku-5.5 | 60-minute | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0029* | 16.6 |
| anthropic/claude-haiku-5.5 | 60-minute | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0022* | 14.3 |
| anthropic/claude-haiku-5.5 | 60-minute | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0033* | 19.3 |
| anthropic/claude-haiku-5.5 | body-scan | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0019* | 11.1 |
| anthropic/claude-haiku-5.5 | body-scan | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0017* | 10.5 |
| anthropic/claude-haiku-5.5 | body-scan | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0015* | 10.2 |
| anthropic/claude-haiku-5.5 | kids-bedtime | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0024* | 12.7 |
| anthropic/claude-haiku-5.5 | kids-bedtime | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0017* | 9.3 |
| anthropic/claude-haiku-5.5 | kids-bedtime | 2 | ✓ | ✓ 0 | ✓ | ✗ | ✓ | – | ✗ | 4 | $0.0037* | 17.5 |
| anthropic/claude-haiku-5.5 | revision | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0055* | 26.5 |
| anthropic/claude-haiku-5.5 | revision | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.0056* | 24.5 |
| anthropic/claude-haiku-5.5 | revision | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.0062* | 25.0 |
| openai/gpt-6.1-terra | sleep-countdown | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0059 | 12.2 |
| openai/gpt-6.1-terra | sleep-countdown | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0070 | 15.2 |
| openai/gpt-6.1-terra | sleep-countdown | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.0066 | 14.3 |
| openai/gpt-6.1-terra | box-breathing | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0052 | 11.0 |
| openai/gpt-6.1-terra | box-breathing | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0054 | 11.7 |
| openai/gpt-6.1-terra | box-breathing | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0053 | 11.4 |
| openai/gpt-6.1-terra | 4-7-8 | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0056 | 12.8 |
| openai/gpt-6.1-terra | 4-7-8 | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0065 | 13.5 |
| openai/gpt-6.1-terra | 4-7-8 | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0059 | 11.8 |
| openai/gpt-6.1-terra | 60-minute | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0070 | 15.9 |
| openai/gpt-6.1-terra | 60-minute | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0060 | 14.3 |
| openai/gpt-6.1-terra | 60-minute | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0058 | 13.2 |
| openai/gpt-6.1-terra | body-scan | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0153 | 31.4 |
| openai/gpt-6.1-terra | body-scan | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0152 | 30.8 |
| openai/gpt-6.1-terra | body-scan | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0148 | 31.6 |
| openai/gpt-6.1-terra | kids-bedtime | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0052 | 12.5 |
| openai/gpt-6.1-terra | kids-bedtime | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0050 | 12.0 |
| openai/gpt-6.1-terra | kids-bedtime | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0047 | 10.7 |
| openai/gpt-6.1-terra | revision | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.0198 | 39.5 |
| openai/gpt-6.1-terra | revision | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.0177 | 36.1 |
| openai/gpt-6.1-terra | revision | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.0205 | 44.9 |
| google/gemini-4-argon | sleep-countdown | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.0289 | 30.4 |
| google/gemini-4-argon | sleep-countdown | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | ✓ | ✗ | 5 | $0.0301 | 72.1 |
| google/gemini-4-argon | sleep-countdown | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | ✓ | ✗ | 5 | $0.0339 | 435.6 |
| google/gemini-4-argon | box-breathing | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0286 | 18.0 |
| google/gemini-4-argon | box-breathing | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0287 | 20.1 |
| google/gemini-4-argon | box-breathing | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | – | ✗ | 4 | $0.0238 | 19.1 |
| google/gemini-4-argon | 4-7-8 | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0286 | 20.0 |
| google/gemini-4-argon | 4-7-8 | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0281 | 20.4 |
| google/gemini-4-argon | 4-7-8 | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0280 | 25.1 |
| google/gemini-4-argon | 60-minute | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0362 | 30.7 |
| google/gemini-4-argon | 60-minute | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | – | ✗ | 4 | $0.0333 | 35.4 |
| google/gemini-4-argon | 60-minute | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0252 | 25.9 |
| google/gemini-4-argon | body-scan | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | – | ✗ | 5 | $0.0439 | 54.5 |
| google/gemini-4-argon | body-scan | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | – | ✗ | 5 | $0.0404 | 49.6 |
| google/gemini-4-argon | body-scan | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0456 | 137.3 |
| google/gemini-4-argon | kids-bedtime | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | – | ✗ | 5 | $0.0277 | 37.1 |
| google/gemini-4-argon | kids-bedtime | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | – | ✗ | 5 | $0.0266 | 27.6 |
| google/gemini-4-argon | kids-bedtime | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0322 | 37.4 |
| google/gemini-4-argon | revision | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | ✓ | ✗ | 4 | $0.0880 | 63.6 |
| google/gemini-4-argon | revision | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | ✓ | ✗ | 4 | $0.0916 | 73.8 |
| google/gemini-4-argon | revision | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✗ | ✓ | ✗ | 5 | $0.0743 | 49.6 |
| google/gemini-4-neon | sleep-countdown | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.1107 | 49.5 |
| google/gemini-4-neon | sleep-countdown | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.1451 | 58.4 |
| google/gemini-4-neon | sleep-countdown | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.1043 | 43.0 |
| google/gemini-4-neon | box-breathing | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0846 | 32.2 |
| google/gemini-4-neon | box-breathing | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.1036 | 42.9 |
| google/gemini-4-neon | box-breathing | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.0849 | 33.0 |
| google/gemini-4-neon | 4-7-8 | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.1149 | 45.1 |
| google/gemini-4-neon | 4-7-8 | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.1123 | 41.5 |
| google/gemini-4-neon | 4-7-8 | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 4 | $0.1156 | 38.8 |
| google/gemini-4-neon | 60-minute | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0886 | 80.1 |
| google/gemini-4-neon | 60-minute | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.1054 | 137.6 |
| google/gemini-4-neon | 60-minute | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.1394 | 102.5 |
| google/gemini-4-neon | body-scan | 0 | ✓ | ✗ 1 | ✓ | ✓ | ✓ | – | ✗ | 5 | $0.1355 | 120.1 |
| google/gemini-4-neon | body-scan | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.1107 | 98.2 |
| google/gemini-4-neon | body-scan | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0802 | 107.9 |
| google/gemini-4-neon | kids-bedtime | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.1105 | 43.9 |
| google/gemini-4-neon | kids-bedtime | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0845 | 36.8 |
| google/gemini-4-neon | kids-bedtime | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | – | ✓ | 5 | $0.0844 | 38.6 |
| google/gemini-4-neon | revision | 0 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.2516 | 104.1 |
| google/gemini-4-neon | revision | 1 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 5 | $0.1928 | 71.3 |
| google/gemini-4-neon | revision | 2 | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | $0.2350 | 92.6 |

| model | briefs passed | runs passed | total cost | mean seconds |
|---|---|---|---|---|
| anthropic/claude-sonnet-5.5 | 7/7 | 21/21 | $0.9640 | 16.6 |
| anthropic/claude-haiku-5.5 | 5/7 | 19/21 | $0.0589 | 15.1 |
| openai/gpt-6.1-terra | 7/7 | 21/21 | $0.1904 | 19.4 |
| google/gemini-4-argon | 1/7 | 10/21 | $0.8237 | 61.1 |
| google/gemini-4-neon | 6/7 | 20/21 | $2.5948 | 67.5 |

Cheapest model passing every hard check on every brief: **openai/gpt-6.1-terra** ($0.1904)

_pacing shows the first draft's issue count; countdown is – where the brief asks for none._
_Cost marked * is token counts at Anthropic list price (the Gateway reports 0 on BYOK)._
_judge: 1–5 for "reads like a calm, natural meditation"; never part of pass._

