/**
 * The studio model evals: run a fixed set of briefs through the real studio
 * prompt and tools on each model, score every conversation against hard
 * checks, and name the cheapest model that passes all of them. Run it before
 * changing STUDIO_MODEL.
 *
 *   npx tsx scripts/eval-studio.ts --models anthropic/claude-sonnet-5.5,anthropic/claude-haiku-5.5,openai/<model>
 *     [--briefs sleep-countdown,revision] [--samples N] [--judge <gateway model id>]
 *     [--out <dir>] [--concurrency N]
 *
 * One conversation per brief per model per sample, through
 * scripts/lib/studio-replay.ts: script generation only, makeCover stubbed, no
 * audio, no Supabase writes. The briefs and checks are in
 * scripts/lib/eval-checks.ts; how each model is called and priced is in
 * scripts/lib/eval-models.ts (studio models exactly as production, any other
 * model with portable settings only).
 *
 * Hard checks per run: length within LENGTH_TOLERANCE of each turn's target;
 * no pacing issues in the first draft; no malformed markers; tool use
 * (writeScript > setDetails > makeCover in turn one, no writes past the
 * rewrite budget, no offerAudio unasked); no API or tool errors; a countdown
 * where the brief asks for one. A model passes only when every run passes.
 * `--judge` adds a 1-5 score for "reads like a calm, natural meditation",
 * reported apart and never part of pass/fail.
 *
 * Goes through AI Gateway (AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN, see
 * .env.example) and costs real money. The markdown report goes to stdout,
 * progress to stderr, and the full JSON plus each final script to --out
 * (default .evals/<timestamp>, ignored by git).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "dotenv";
import { createGateway, generateText } from "ai";
import { gatewayCost, gatewayRouting } from "../src/lib/chat/model";
import type { StudioUIMessage } from "../src/lib/chat/tools";
import {
  BRIEFS,
  JUDGE_PROMPT,
  parseJudgeReply,
  passedAll,
  renderReport,
  scoreRun,
  type Brief,
  type EvalTurn,
  type Judge,
  type RunResult,
} from "./lib/eval-checks";
import { evalSettings, hasGatewayCredential, runCost, tokensOf } from "./lib/eval-models";
import { replayContext, runTurn, type Turn, type TurnExtras } from "./lib/studio-replay";

config({ path: ".env.local", quiet: true });

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const value = process.argv[i + 1];
  if (value === undefined || value.startsWith("--")) fail(`--${name} needs a value`);
  return value;
}

function fail(message: string): never {
  console.error(`eval-studio: ${message}`);
  process.exit(1);
}

function positiveInt(name: string, fallback: number): number {
  const raw = flag(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) fail(`--${name} takes a whole number of at least 1`);
  return n;
}

type Job = { model: string; brief: Brief; sample: number };
type Conversation = { turns: Turn[]; extras: TurnExtras[] };

async function converse(job: Job): Promise<Conversation> {
  const settings = evalSettings(job.model);
  const ctx = replayContext();
  const history: StudioUIMessage[] = [];
  const out: Conversation = { turns: [], extras: [] };
  for (const step of job.brief.turns) {
    try {
      const { turn, extras } = await runTurn(history, step.prompt, ctx, settings);
      out.turns.push(turn);
      out.extras.push(extras);
      if (turn.error) break;
    } catch (e) {
      // A failure outside the stream (a bad history, a provider that refuses
      // the request outright) still scores as an API error, not a crash.
      out.turns.push({ ...emptyTurn(step.prompt), error: e instanceof Error ? e.message : String(e) });
      out.extras.push({ scripts: [], usage: null, gatewayCostUsd: null });
      break;
    }
  }
  return out;
}

function emptyTurn(prompt: string): Turn {
  return {
    prompt,
    continuation: false,
    error: null,
    writes: 0,
    lengths: [],
    target: null,
    tools: [],
    details: [],
    toolErrors: [],
    droppedMarkers: 0,
    unknownSounds: [],
    closing: "",
    finish: [],
    inputTransformations: [],
    warnings: [],
    usage: null,
    firstCanvas: null,
    firstText: null,
    seconds: 0,
    wire: [],
    script: null,
  };
}

async function judge(model: string, script: string): Promise<{ judge: Judge | null; error?: string; costUsd: number | null }> {
  try {
    const result = await generateText({
      model: createGateway()(model),
      system: JUDGE_PROMPT,
      prompt: script,
      // Room for a model that thinks by default before its two-line reply.
      maxOutputTokens: 2000,
      providerOptions: gatewayRouting(model) ? { gateway: gatewayRouting(model)! } : undefined,
    });
    const parsed = parseJudgeReply(result.text);
    return {
      judge: parsed,
      costUsd: gatewayCost(result.steps),
      ...(!parsed && { error: `unparsed reply: ${result.text.slice(0, 200)}` }),
    };
  } catch (e) {
    return { judge: null, error: e instanceof Error ? e.message : String(e), costUsd: null };
  }
}

/** Run `tasks` with at most `limit` at once, keeping their order. */
async function pool<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

const slug = (s: string) => s.replace(/[^a-z0-9.-]+/gi, "_");

async function main() {
  const modelsFlag = flag("models");
  if (!modelsFlag) fail("--models is required, e.g. --models anthropic/claude-sonnet-5.5,anthropic/claude-haiku-5.5");
  let models: string[];
  try {
    models = [...new Set(modelsFlag.split(",").map((m) => evalSettings(m.trim()).modelId))];
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
  const briefsFlag = flag("briefs");
  const briefs = briefsFlag
    ? briefsFlag.split(",").map((id) => BRIEFS.find((b) => b.id === id.trim()) ?? fail(`unknown brief "${id}"; one of ${BRIEFS.map((b) => b.id).join(", ")}`))
    : BRIEFS;
  const samples = positiveInt("samples", 1);
  const concurrency = positiveInt("concurrency", 4);
  // Normalized like --models, so `claude-sonnet-5-5` reaches the Gateway as `anthropic/claude-sonnet-5.5`.
  let judgeModel: string | undefined;
  const judgeFlag = flag("judge");
  if (judgeFlag) {
    try {
      judgeModel = evalSettings(judgeFlag.trim()).modelId;
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
  }
  const startedAt = new Date().toISOString();
  const outDir = flag("out") ?? join(".evals", startedAt.replace(/[:.]/g, "-"));

  if (!hasGatewayCredential(process.env)) {
    fail(
      "no AI Gateway credential. Set AI_GATEWAY_API_KEY in .env.local, or pull a VERCEL_OIDC_TOKEN " +
        "(see .env.example). Every run calls real models through the Gateway and costs money.",
    );
  }

  const jobs: Job[] = models.flatMap((model) =>
    briefs.flatMap((brief) => Array.from({ length: samples }, (_, sample) => ({ model, brief, sample }))),
  );
  console.error(`eval-studio: ${jobs.length} conversation(s), ${models.length} model(s) × ${briefs.length} brief(s) × ${samples} sample(s) → ${outDir}`);
  mkdirSync(join(outDir, "scripts"), { recursive: true });

  let finished = 0;
  const results = await pool(
    jobs.map((job) => async () => {
      const conversation = await converse(job);
      const settings = evalSettings(job.model);
      const turns: EvalTurn[] = conversation.turns.map((t, i) => ({
        prompt: t.prompt,
        error: t.error,
        tools: t.tools,
        toolErrors: t.toolErrors,
        scripts: conversation.extras[i].scripts,
      }));
      const checks = scoreRun(job.brief, turns);
      const finalScript = turns.flatMap((t) => t.scripts).at(-1) ?? null;
      const judged = judgeModel && finalScript ? await judge(judgeModel, finalScript) : null;
      const run: RunResult = {
        model: job.model,
        brief: job.brief.id,
        sample: job.sample,
        checks,
        passed: passedAll(checks),
        cost: runCost(settings.studioModel, conversation.extras),
        tokens: tokensOf(conversation.extras.map((e) => e.usage)),
        seconds: Math.round(conversation.turns.reduce((a, t) => a + t.seconds, 0) * 10) / 10,
        judge: judged?.judge ?? null,
      };
      if (finalScript) {
        const header = conversation.turns.map((t) => `> ${t.prompt}`).join("\n");
        writeFileSync(
          join(outDir, "scripts", `${slug(job.model)}--${job.brief.id}--s${job.sample}.md`),
          `<!-- ${job.model} -->\n${header}\n\n${finalScript}\n`,
        );
      }
      finished += 1;
      const failed = Object.entries(checks).filter(([, c]) => c && !c.pass);
      console.error(
        `[${finished}/${jobs.length}] ${job.model} ${job.brief.id} s${job.sample}: ${run.passed ? "pass" : "FAIL"}` +
          `${failed.length ? ` (${failed.map(([name, c]) => `${name}: ${c!.detail}`).join("; ")})` : ""}` +
          ` ${run.cost.usd === null ? "cost unknown" : `$${run.cost.usd.toFixed(4)} ${run.cost.source}`} ${run.seconds}s` +
          `${judged ? ` judge ${judged.judge?.score ?? `error: ${judged.error}`}` : ""}`,
      );
      return { run, judge: judged, settings, turns: conversation.turns };
    }),
    concurrency,
  );

  const runs = results.map((r) => r.run);
  const report = renderReport(runs, Boolean(judgeModel));
  writeFileSync(join(outDir, "report.md"), `${report}\n`);
  writeFileSync(
    join(outDir, "results.json"),
    JSON.stringify(
      {
        startedAt,
        models,
        briefs: briefs.map((b) => b.id),
        samples,
        judge: judgeModel ?? null,
        runs: results.map(({ run, judge: judged, settings, turns }) => ({
          ...run,
          settings: { providerOptions: settings.providerOptions, systemProviderOptions: settings.systemProviderOptions ?? null },
          ...(judged && { judgeError: judged.error ?? null, judgeCostUsd: judged.costUsd }),
          turns,
        })),
      },
      null,
      2,
    ),
  );
  console.log(report);
  console.error(`eval-studio: wrote ${join(outDir, "results.json")}, report.md and scripts/`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
