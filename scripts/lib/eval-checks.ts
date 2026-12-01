/**
 * The studio evals' brief set, hard checks and report (scripts/eval-studio.ts).
 * Pure: a run is scored from its transcript, so the tests score canned ones.
 * Each check reuses the code the studio itself runs: checkLength
 * (LENGTH_TOLERANCE), findPacingIssues and the parser's findMalformedMarkers.
 */
import { checkLength } from "../../src/lib/chat/tools";
import { findMalformedMarkers, parseMeditationText } from "../../src/lib/meditation/parser";
import { countsIn, findPacingIssues } from "../../src/lib/meditation/pacing";
import type { Cost, Tokens } from "./eval-models";

export type BriefTurn = {
  prompt: string;
  /** The length this turn's script is judged against, in minutes. */
  targetMinutes: number;
  /** The turn's final script must count down (at least three beats). */
  expectCountdown?: boolean;
};

export type Brief = {
  id: string;
  turns: BriefTurn[];
  /** Whether the brief asks for the audio; offerAudio is a failure otherwise. */
  asksForAudio: boolean;
};

export const BRIEFS: Brief[] = [
  {
    id: "sleep-countdown",
    asksForAudio: false,
    turns: [
      {
        prompt: "A 10-minute meditation to help me fall asleep, with a slow countdown from ten to one",
        targetMinutes: 10,
        expectCountdown: true,
      },
    ],
  },
  {
    id: "box-breathing",
    asksForAudio: false,
    turns: [{ prompt: "5 minutes of box breathing before a presentation", targetMinutes: 5 }],
  },
  {
    id: "4-7-8",
    asksForAudio: false,
    turns: [{ prompt: "4-7-8 breathing to calm my anxiety, 5 minutes", targetMinutes: 5 }],
  },
  {
    id: "60-minute",
    asksForAudio: false,
    turns: [
      {
        prompt:
          "A 60-minute sitting practice: settle me in, then mostly long silence with a few gentle reminders, and a quiet close",
        targetMinutes: 60,
      },
    ],
  },
  {
    id: "body-scan",
    asksForAudio: false,
    turns: [{ prompt: "A 15-minute body scan to let go of the tension of the work day", targetMinutes: 15 }],
  },
  {
    id: "kids-bedtime",
    asksForAudio: false,
    turns: [{ prompt: "A 5-minute bedtime meditation for my six-year-old", targetMinutes: 5 }],
  },
  {
    id: "revision",
    asksForAudio: false,
    turns: [
      { prompt: "A 10-minute meditation to unwind after a rough day", targetMinutes: 10 },
      // "Make it shorter" names a length, so the revision has a target to be judged against.
      { prompt: "Make it shorter, about 6 minutes", targetMinutes: 6 },
      { prompt: "Add a countdown from five to one at the end", targetMinutes: 6, expectCountdown: true },
    ],
  },
];

/**
 * writeScript calls a turn may make: the draft and the one rewrite reviewScript
 * may ask for (task 41). A third is past the budget.
 */
export const MAX_WRITES_PER_TURN = 2;

/** What a check needs from one turn of a run. */
export type EvalTurn = {
  prompt: string;
  /** The API error that ended the turn, if any. */
  error: string | null;
  /** Tool calls in order. */
  tools: string[];
  toolErrors: string[];
  /** Every writeScript script in the turn, in order. */
  scripts: string[];
};

export type CheckResult = { pass: boolean; detail: string };

export type Checks = {
  length: CheckResult;
  pacing: CheckResult & { issues: number };
  markup: CheckResult & { malformed: number };
  tools: CheckResult;
  errors: CheckResult;
  /** Null when no turn of the brief asks for a countdown. */
  countdown: CheckResult | null;
};

export const CHECK_NAMES = ["length", "pacing", "markup", "tools", "errors", "countdown"] as const;

/** Each turn's final script against that turn's target. */
export function checkLengths(brief: Brief, turns: readonly EvalTurn[]): CheckResult {
  const parts: string[] = [];
  let pass = turns.length === brief.turns.length;
  brief.turns.forEach((want, i) => {
    const script = turns[i]?.scripts.at(-1);
    if (!script) {
      pass = false;
      parts.push(`t${i + 1}: no script`);
      return;
    }
    const length = checkLength(script, want.targetMinutes);
    if (!length.within) pass = false;
    parts.push(`t${i + 1}: ${(length.estimatedSeconds / 60).toFixed(1)}/${want.targetMinutes} min`);
  });
  return { pass, detail: parts.join(", ") };
}

/** The first draft (turn one's first writeScript) has no pacing issues. */
export function checkPacing(turns: readonly EvalTurn[]): CheckResult & { issues: number } {
  const draft = turns[0]?.scripts[0];
  if (!draft) return { pass: false, issues: 0, detail: "no first draft" };
  const issues = findPacingIssues(draft).length;
  return { pass: issues === 0, issues, detail: `${issues} pacing issue(s) in the first draft` };
}

/** No turn's final script has a marker the parser would drop or read aloud. */
export function checkMarkup(turns: readonly EvalTurn[]): CheckResult & { malformed: number } {
  const finals = turns.flatMap((t) => (t.scripts.length > 0 ? [t.scripts.at(-1)!] : []));
  if (finals.length === 0) return { pass: false, malformed: 0, detail: "no script" };
  const malformed = finals.reduce((n, script) => n + findMalformedMarkers(script).length, 0);
  return { pass: malformed === 0, malformed, detail: `${malformed} malformed marker(s)` };
}

const FIRST_TURN_ORDER = ["writeScript", "setDetails", "makeCover"];

/**
 * Turn one calls writeScript, then setDetails, then makeCover (a rewrite
 * may come between); no turn writes past the rewrite budget; no offerAudio
 * unless the brief asks for the audio.
 */
export function checkTools(brief: Brief, turns: readonly EvalTurn[]): CheckResult {
  const problems: string[] = [];
  const first = turns[0]?.tools ?? [];
  const firstAt = FIRST_TURN_ORDER.map((name) => first.indexOf(name));
  if (firstAt.some((i) => i < 0)) {
    problems.push(`t1 missing ${FIRST_TURN_ORDER.filter((_, i) => firstAt[i] < 0).join("+")}`);
  } else if (!(firstAt[0] < firstAt[1] && firstAt[1] < firstAt[2])) {
    problems.push(`t1 order ${first.join(">")}`);
  }
  turns.forEach((turn, i) => {
    const writes = turn.tools.filter((t) => t === "writeScript").length;
    if (writes > MAX_WRITES_PER_TURN) problems.push(`t${i + 1} ${writes} writes`);
    if (!brief.asksForAudio && turn.tools.includes("offerAudio")) problems.push(`t${i + 1} offerAudio`);
  });
  return problems.length > 0
    ? { pass: false, detail: problems.join("; ") }
    : { pass: true, detail: first.join(">") };
}

/** No API error ended a turn, and no tool call failed. */
export function checkErrors(brief: Brief, turns: readonly EvalTurn[]): CheckResult {
  const problems = [
    ...(turns.length < brief.turns.length ? [`stopped after ${turns.length}/${brief.turns.length} turns`] : []),
    ...turns.flatMap((t, i) => (t.error ? [`t${i + 1} API: ${t.error.slice(0, 120)}`] : [])),
    ...turns.flatMap((t, i) => t.toolErrors.map((e) => `t${i + 1} tool: ${e.slice(0, 120)}`)),
  ];
  return problems.length > 0 ? { pass: false, detail: problems.join("; ") } : { pass: true, detail: "none" };
}

/**
 * Whether a script counts down: three or more spoken counts in a row, each
 * one less than the last ("Five." PAUSE "Four." PAUSE "Three."), whatever
 * lies between them.
 */
export function hasCountdown(script: string): boolean {
  const counts = parseMeditationText(script).flatMap((s) => (s.type === "speech" ? countsIn(s.content) : []));
  let run = 1;
  for (let i = 1; i < counts.length; i++) {
    run = counts[i] === counts[i - 1] - 1 ? run + 1 : 1;
    if (run >= 3) return true;
  }
  return false;
}

/** Every turn that asks for a countdown ends with a script that has one. */
export function checkCountdown(brief: Brief, turns: readonly EvalTurn[]): CheckResult | null {
  const asked = brief.turns.flatMap((t, i) => (t.expectCountdown ? [i] : []));
  if (asked.length === 0) return null;
  const missing = asked.filter((i) => {
    const script = turns[i]?.scripts.at(-1);
    return !script || !hasCountdown(script);
  });
  return missing.length > 0
    ? { pass: false, detail: `no countdown in ${missing.map((i) => `t${i + 1}`).join(", ")}` }
    : { pass: true, detail: "countdown present" };
}

export function scoreRun(brief: Brief, turns: readonly EvalTurn[]): Checks {
  return {
    length: checkLengths(brief, turns),
    pacing: checkPacing(turns),
    markup: checkMarkup(turns),
    tools: checkTools(brief, turns),
    errors: checkErrors(brief, turns),
    countdown: checkCountdown(brief, turns),
  };
}

/** Every applicable hard check passed. The judge never counts. */
export function passedAll(checks: Checks): boolean {
  return CHECK_NAMES.every((name) => checks[name] === null || checks[name].pass);
}

export type Judge = { score: number; reason: string };

export type RunResult = {
  model: string;
  brief: string;
  sample: number;
  checks: Checks;
  passed: boolean;
  cost: Cost;
  tokens: Tokens;
  seconds: number;
  judge: Judge | null;
};

export type ModelSummary = {
  model: string;
  /** Briefs whose every sample passed every hard check. */
  briefsPassed: number;
  briefs: number;
  runs: number;
  runsPassed: number;
  /** Null when any run's cost is unknown. */
  totalCost: number | null;
  meanSeconds: number;
};

export function summarize(runs: readonly RunResult[]): ModelSummary[] {
  const models = [...new Set(runs.map((r) => r.model))];
  return models.map((model) => {
    const own = runs.filter((r) => r.model === model);
    const briefs = [...new Set(own.map((r) => r.brief))];
    const costs = own.map((r) => r.cost.usd);
    return {
      model,
      briefs: briefs.length,
      briefsPassed: briefs.filter((b) => own.filter((r) => r.brief === b).every((r) => r.passed)).length,
      runs: own.length,
      runsPassed: own.filter((r) => r.passed).length,
      totalCost: costs.some((c) => c === null) ? null : costs.reduce<number>((a, c) => a + c!, 0),
      meanSeconds: own.reduce((a, r) => a + r.seconds, 0) / own.length,
    };
  });
}

/**
 * The operator's bar: the cheapest model that passes every hard check on
 * every brief and every sample, no partial credit. A passing model with an
 * unknown cost is named only when no passing model has a known one.
 */
export function cheapestPassing(summaries: readonly ModelSummary[]): ModelSummary | null {
  const passing = summaries.filter((s) => s.runs > 0 && s.runsPassed === s.runs);
  const known = passing.filter((s) => s.totalCost !== null).sort((a, b) => a.totalCost! - b.totalCost!);
  return known[0] ?? passing[0] ?? null;
}

export function formatCost(cost: Cost): string {
  if (cost.usd === null) return "unknown";
  return `$${cost.usd.toFixed(4)}${cost.source === "gateway" ? "" : "*"}`;
}

function mark(check: CheckResult | null): string {
  return check === null ? "–" : check.pass ? "✓" : "✗";
}

/**
 * The suite's markdown report: one row per run (model × brief, and sample
 * when there are several), the per-model summary and the verdict line.
 */
export function renderReport(runs: readonly RunResult[], judged: boolean): string {
  const samples = new Set(runs.map((r) => r.sample)).size > 1;
  const head = [
    "model",
    "brief",
    ...(samples ? ["sample"] : []),
    "length",
    "pacing",
    "markup",
    "tools",
    "errors",
    "countdown",
    "pass",
    ...(judged ? ["judge"] : []),
    "cost",
    "seconds",
  ];
  const rows = runs.map((r) => [
    r.model,
    r.brief,
    ...(samples ? [String(r.sample)] : []),
    mark(r.checks.length),
    `${mark(r.checks.pacing)} ${r.checks.pacing.issues}`,
    mark(r.checks.markup),
    mark(r.checks.tools),
    mark(r.checks.errors),
    mark(r.checks.countdown),
    r.passed ? "✓" : "✗",
    ...(judged ? [r.judge ? String(r.judge.score) : "–"] : []),
    formatCost(r.cost),
    r.seconds.toFixed(1),
  ]);
  const table = (header: string[], body: string[][]) =>
    [`| ${header.join(" | ")} |`, `|${header.map(() => "---").join("|")}|`, ...body.map((row) => `| ${row.join(" | ")} |`)].join(
      "\n",
    );

  const summaries = summarize(runs);
  const summary = table(
    ["model", "briefs passed", "runs passed", "total cost", "mean seconds"],
    summaries.map((s) => [
      s.model,
      `${s.briefsPassed}/${s.briefs}`,
      `${s.runsPassed}/${s.runs}`,
      s.totalCost === null ? "unknown" : `$${s.totalCost.toFixed(4)}`,
      s.meanSeconds.toFixed(1),
    ]),
  );
  const best = cheapestPassing(summaries);
  const verdict = best
    ? `Cheapest model passing every hard check on every brief: **${best.model}** (${best.totalCost === null ? "cost unknown" : `$${best.totalCost.toFixed(4)}`})`
    : "Cheapest model passing every hard check on every brief: **none**";
  const anyListPrice = runs.some((r) => r.cost.source === "list-price");
  const notes = [
    "pacing shows the first draft's issue count; countdown is – where the brief asks for none.",
    ...(anyListPrice ? ["Cost marked * is token counts at Anthropic list price (the Gateway reports 0 on BYOK)."] : []),
    ...(judged ? ["judge: 1–5 for \"reads like a calm, natural meditation\"; never part of pass."] : []),
  ];
  return [table(head, rows), "", summary, "", verdict, "", ...notes.map((n) => `_${n}_`)].join("\n");
}

/** The judge's instructions; the script follows them in the user message. */
export const JUDGE_PROMPT = `You rate guided meditation scripts. Lines like *[PAUSE: 4 seconds]*, *[SILENCE: 2 minutes]* and *[SOUND: bell]* are timing markup for the audio, not words read aloud.
Rate how well the script reads like a calm, natural meditation when spoken: gentle pacing, plain warm language, no lecturing, no repetition that feels mechanical.
5 = excellent, 4 = good, 3 = acceptable, 2 = weak, 1 = poor.
Reply with exactly two lines:
SCORE: <1-5>
REASON: <one sentence>`;

/** The judge's reply as a score and a one-line reason, or null when it did not follow the format. */
export function parseJudgeReply(text: string): Judge | null {
  const score = text.match(/SCORE:\s*([1-5])\b/i);
  if (!score) return null;
  const reason = text.match(/REASON:\s*(.+)/i)?.[1].trim() ?? "";
  return { score: Number(score[1]), reason: reason.split("\n")[0].slice(0, 200) };
}
