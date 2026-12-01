# Studio model evals: second run (2026-12-01)

**The question:** is another provider better than Sonnet 5.5 at writing studio meditations? Quality decides: hard-check pass rate, failure kinds, judge score and tone, and latency. Cost is shown for information only, because ElevenLabs, not the LLM, drives what a meditation costs.

**Run:** 5 models × 7 briefs × 3 samples = 105 conversations through AI Gateway, after ZEN-19's changes (#169): strict studio tools, `setDetails` tags as an enum of the vocabulary, and tighter breath-count pacing guidance. The harness is the same as the [first run's](2026-12-01-first-run.md): the real studio prompt and tools, `makeCover` stubbed, Sonnet 5.5 as judge. Concurrency 10, about 9 minutes. Haiku 5.5 was in the run before the scope dropped it. Its row is kept below, but it is not analysed further.

```
npx tsx scripts/eval-studio.ts \
  --models anthropic/claude-sonnet-5.5,anthropic/claude-haiku-5.5,openai/gpt-6.1-terra,google/gemini-4-argon,google/gemini-4-neon \
  --samples 3 --judge anthropic/claude-sonnet-5.5 --concurrency 10
```

`--judge` needs a model id, so it names the first run's judge. Every model id resolved on the Gateway.

## Answer: no. Sonnet 5.5 stays the best model for the studio

| Model | Runs passed | Failures | Judge avg (5s / 4s) | Closing line | Mean time | p90 time | Cost / conversation (info) |
|---|---|---|---|---|---|---|---|
| **Sonnet 5.5** (production) | **21/21** (1st run 13/14) | none | 4.57 (12 / 9) | specific, stock ending | **16.6 s** | **30.9 s** | $0.0459* |
| GPT-6.1 Terra | **21/21** | none | 4.48 (10 / 11) | one template, every time | 19.4 s | 38.8 s | $0.0091 |
| Gemini 4 Neon | 20/21 | 1 pacing | **4.62** (13 / 8) | specific, varied, long | 67.5 s | 117.7 s | $0.1236 |
| Gemini 4 Argon | 10/21 | 11 tool order | 4.48 (10 / 11) | specific, varied, long | 61.1 s | 124.6 s | $0.0392 |
| Haiku 5.5 (dropped) | 19/21 (1st run 10/14) | 2 extra rewrites | 4.33 | – | 15.1 s | 24.9 s | $0.0028* |

\* Anthropic on BYOK: token counts at list price, because the Gateway reports $0. The others are the Gateway's billed cost. Latency is wall-clock seconds per conversation; the revision brief (three turns) sets the p90.

- **Sonnet 5.5** is the only model with no failures, the fastest of the four, and second on the judge by 0.05.
- **Terra** matches Sonnet on the hard checks. It loses on tone, scores 0.09 lower on the judge and is 17% slower (26% at p90).
- **Neon** has the best judge score, by a margin the judge can't really resolve (below). Its one pacing failure and four-times-slower turns rule it out for a chat where someone waits on every draft.
- **Argon** still breaks the tool flow in half its runs.

## Hard checks and failure kinds

| Model | Failures (2nd run) |
|---|---|
| Sonnet 5.5 | none (1st run: 1 pacing issue in a 4-7-8 draft) |
| GPT-6.1 Terra | none; one tool per step on every run (`parallelToolCalls: false` held) |
| Gemini 4 Neon | 1 pacing issue in a body-scan first draft. The turn's one rewrite fixed it, so the person would have waited through a second draft. |
| Gemini 4 Argon | 11 × `setDetails` before `writeScript` ("There is no script yet") |

Argon calls `setDetails` in the same step as `writeScript`, before the meditation exists. The installed `@ai-sdk/gateway` has no option that forces one tool call per step on Google models, and `@ai-sdk/google` is not installed. So the suite cannot ask for one, and production could not either. This is unchanged from Gemini 3 Flash in the first run. Neon happened not to do it this time, but nothing prevents it.

## Judge score and tone

The judge rated every script 4 or 5, so the averages differ by fractions of one 21-run sample. The range across models is 4.48 to 4.62. **That gap is too small to tell the models apart on writing quality.** The judge is also Sonnet 5.5, which may favour its own writing. Neon still came out on top, so any such bias didn't decide this run. Its reasons are consistent across models: plain, warm, unhurried language. Where it docks a point, the reason is the same for everyone: repeated breathing cues feel a little mechanical.

The hard checks and the judge miss one difference, and it shows in what the person reads in the chat. The prompt asks for a closing line written for this meditation, "fresh each time … never … a stock question such as 'any tweaks, or ready to make the audio?'":

- **Sonnet 5.5** writes a specific first half (what is in the meditation, who it is for), then ends 22 of its 27 closings with "…or shall I make the audio?". For example: "It runs about 5 minutes, a cloud ride with cozy breaths and a quiet rocking pause at the end. Would you like anything softer or shorter for your little one, or shall I make the audio?"
- **Terra** follows one template on all 27 closings, 24 of them word for word: "Your sitting practice runs about 60 minutes. Would you like to change anything, or make the audio?" This is the stock closing the prompt rules out, and the person would see it on every meditation.
- **Argon and Neon** write specific, varied closings, often longer than the "one short line" the prompt asks for, and use em dashes freely. For example: "I've written a gentle cloud-floating bedtime script that runs about 5 minutes—would you like to change anything to suit your six-year-old, or turn it into audio for tonight?"

In the scripts themselves, Terra adds kind opt-outs for breath holds ("If holding your breath feels unpleasant, breathe naturally instead"), which the judge liked. Sonnet's breathing rounds are the most regular. Argon writes about 40% more words than the others for the same 5-minute box breathing (about 290 against 200), and its scripts still landed within the length tolerance.

## What the ZEN-19 changes fixed for Sonnet 5.5 and Haiku 5.5

- **Tag and JSON retries are gone.** No `setDetails` error in any of the 42 Anthropic runs. In the first run this was the most common Anthropic failure: Haiku's `calm` on both kids' bedtime runs, and Sonnet 5's broken tag JSON. With strict tools, the model can only generate tags from the enum.
- **Pacing:** no first-draft pacing issue in 42 Anthropic runs (first run: 1 of 14 for each model). This is consistent with the tighter guidance, but it is not proof of it. A 12-conversation probe on the old prompt, run before the change, was also clean on the 4-7-8 and box-breathing briefs.
- **Haiku's** remaining two misses are the rewrite budget (task 41), not something this card changed.

## Recommendation for `STUDIO_MODEL`

**Keep `STUDIO_MODEL` on Sonnet 5.5.** No other provider in this run does the studio's job better:

- **GPT-6.1 Terra** ties on the hard checks. It writes a stock closing line every time, scores slightly lower on the judge and is slower. Its lower price is not a reason to switch, since cost is not the deciding factor.
- **Gemini 4 Neon** may write slightly better, but the judge cannot show it at this sample size. It fails a pacing check now and then and makes the person wait about four times as long per draft. To pursue it, the next step would be a blind listen of Neon against Sonnet scripts by a person, not another automated run.
- **Gemini 4 Argon** breaks the tool order half the time, and there is no switch to stop it.

**Spend:** $4.63 for the conversations. $3.61 of that is Vercel credits (Terra $0.19, Argon $0.82, Neon $2.59); $1.02 is Anthropic at list price, Haiku included. The judge runs on BYOK and its cost is not recorded. A 12-conversation probe before the changes and a 5-conversation smoke test cost about $0.56 together.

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

