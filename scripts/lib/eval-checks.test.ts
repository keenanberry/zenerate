import { describe, expect, it } from "vitest";
import {
  BRIEFS,
  cheapestPassing,
  checkCountdown,
  checkErrors,
  checkLengths,
  checkMarkup,
  checkPacing,
  checkTools,
  hasCountdown,
  parseJudgeReply,
  passedAll,
  renderReport,
  scoreRun,
  summarize,
  type Brief,
  type EvalTurn,
  type RunResult,
} from "./eval-checks";

/** A script of about `minutes` minutes: a line of speech and a SILENCE. */
function script(minutes: number, extra = ""): string {
  return `Let the day settle.\n*[SILENCE: ${minutes} minutes]*\n${extra}Rest here.`;
}

const COUNTDOWN = ["Five.", "*[PAUSE: 2 seconds]*", "Four.", "*[PAUSE: 2 seconds]*", "Three.", "*[PAUSE: 2 seconds]*", ""].join("\n");

function turn(scripts: string[], tools = ["writeScript", "setDetails", "makeCover"], extra: Partial<EvalTurn> = {}): EvalTurn {
  return { prompt: "p", error: null, tools, toolErrors: [], scripts, ...extra };
}

const single: Brief = { id: "one", asksForAudio: false, turns: [{ prompt: "p", targetMinutes: 10 }] };
const revision = BRIEFS.find((b) => b.id === "revision")!;

describe("BRIEFS", () => {
  it("covers the agreed set, each turn with a target", () => {
    expect(BRIEFS.map((b) => b.id)).toEqual([
      "sleep-countdown",
      "box-breathing",
      "4-7-8",
      "60-minute",
      "body-scan",
      "kids-bedtime",
      "revision",
    ]);
    for (const brief of BRIEFS) for (const t of brief.turns) expect(t.targetMinutes).toBeGreaterThan(0);
    expect(revision.turns.map((t) => t.targetMinutes)).toEqual([10, 6, 6]);
    expect(revision.turns[2].expectCountdown).toBe(true);
  });
});

describe("checkLengths", () => {
  it("passes a script within LENGTH_TOLERANCE of the target", () => {
    expect(checkLengths(single, [turn([script(10)])]).pass).toBe(true);
  });

  it("judges the turn's last script, after a rewrite", () => {
    expect(checkLengths(single, [turn([script(4), script(10)])]).pass).toBe(true);
    expect(checkLengths(single, [turn([script(10), script(4)])]).pass).toBe(false);
  });

  it("fails outside the tolerance (2 minutes or 15%) and with no script", () => {
    const result = checkLengths(single, [turn([script(13)])]);
    expect(result.pass).toBe(false);
    expect(result.detail).toMatch(/t1: 13\.\d\/10 min/);
    expect(checkLengths(single, [turn([])]).pass).toBe(false);
  });

  it("judges each revision against its own target", () => {
    const pass = [turn([script(10)]), turn([script(6)], ["writeScript"]), turn([script(6)], ["writeScript"])];
    expect(checkLengths(revision, pass).pass).toBe(true);
    // "Make it shorter" left at 10 minutes.
    const unchanged = [turn([script(10)]), turn([script(10)], ["writeScript"]), turn([script(6)], ["writeScript"])];
    expect(checkLengths(revision, unchanged).pass).toBe(false);
    // A conversation cut short.
    expect(checkLengths(revision, pass.slice(0, 2)).pass).toBe(false);
  });
});

describe("checkPacing", () => {
  it("passes a first draft whose counts each have a PAUSE", () => {
    expect(checkPacing([turn([script(10, COUNTDOWN)])])).toMatchObject({ pass: true, issues: 0 });
  });

  it("fails a count rattled off in one line, and records the count", () => {
    const rattled = script(10, "Ten... nine... eight... seven.\n");
    expect(checkPacing([turn([rattled, script(10)])])).toMatchObject({ pass: false, issues: 1 });
  });

  it("fails with no first draft", () => {
    expect(checkPacing([turn([])]).pass).toBe(false);
  });
});

describe("checkMarkup", () => {
  it("passes clean markup", () => {
    expect(checkMarkup([turn([script(10)])])).toMatchObject({ pass: true, malformed: 0 });
  });

  it("counts malformed markers in each turn's final script", () => {
    const bad = script(10, "*[PAUSE 3]*\nBreathe [PAUSE: 2 seconds] out.\n");
    expect(checkMarkup([turn([script(10), bad])])).toMatchObject({ pass: false, malformed: 2 });
    // A malformed draft the rewrite fixed is fine.
    expect(checkMarkup([turn([bad, script(10)])]).pass).toBe(true);
  });
});

describe("checkTools", () => {
  it("passes writeScript > setDetails > makeCover, with a rewrite between", () => {
    expect(checkTools(single, [turn([script(10)])]).pass).toBe(true);
    expect(checkTools(single, [turn([], ["writeScript", "writeScript", "setDetails", "makeCover"])]).pass).toBe(true);
  });

  it("fails the wrong order or a missing call", () => {
    expect(checkTools(single, [turn([], ["setDetails", "writeScript", "makeCover"])]).detail).toMatch(/order/);
    expect(checkTools(single, [turn([], ["writeScript", "setDetails"])]).detail).toMatch(/missing makeCover/);
  });

  it("fails a write past the rewrite budget, in any turn", () => {
    const third = ["writeScript", "writeScript", "setDetails", "makeCover", "writeScript"];
    expect(checkTools(single, [turn([], third)]).detail).toMatch(/3 writes/);
    const later = [turn([]), turn([], ["writeScript", "writeScript", "writeScript"])];
    expect(checkTools(revision, later).detail).toMatch(/t2 3 writes/);
  });

  it("fails offerAudio unless the brief asks for the audio", () => {
    const tools = ["writeScript", "setDetails", "makeCover", "offerAudio"];
    expect(checkTools(single, [turn([], tools)]).detail).toMatch(/offerAudio/);
    expect(checkTools({ ...single, asksForAudio: true }, [turn([], tools)]).pass).toBe(true);
  });
});

describe("checkErrors", () => {
  it("passes a clean run", () => {
    expect(checkErrors(single, [turn([])]).pass).toBe(true);
  });

  it("fails an API error, a tool error or a conversation cut short", () => {
    expect(checkErrors(single, [turn([], [], { error: "overloaded" })]).detail).toMatch(/t1 API: overloaded/);
    expect(checkErrors(single, [turn([], [], { toolErrors: ["setDetails: bad tag"] })]).detail).toMatch(/tool: setDetails/);
    expect(checkErrors(revision, [turn([])]).detail).toMatch(/stopped after 1\/3/);
  });
});

describe("hasCountdown / checkCountdown", () => {
  it("finds three descending counts, as words or digits, across PAUSE lines", () => {
    expect(hasCountdown(COUNTDOWN)).toBe(true);
    expect(hasCountdown("10.\n*[PAUSE: 2 seconds]*\n9.\n*[PAUSE: 2 seconds]*\n8.")).toBe(true);
  });

  it("ignores counts that are not a countdown", () => {
    expect(hasCountdown("Breathe in for four, hold for seven, out for eight.")).toBe(false);
    expect(hasCountdown("One. Two. Three.")).toBe(false);
    expect(hasCountdown("Five. Four.")).toBe(false);
  });

  it("is n/a for briefs that ask for none, and checks the turn that asks", () => {
    expect(checkCountdown(single, [turn([script(10)])])).toBeNull();
    const withCountdown = [turn([script(10)]), turn([script(6)]), turn([script(6, COUNTDOWN)])];
    expect(checkCountdown(revision, withCountdown)?.pass).toBe(true);
    const without = [turn([script(10)]), turn([script(6)]), turn([script(6)])];
    expect(checkCountdown(revision, without)).toEqual({ pass: false, detail: "no countdown in t3" });
  });
});

describe("scoreRun / passedAll", () => {
  it("passes a run that passes every applicable check", () => {
    expect(passedAll(scoreRun(single, [turn([script(10)])]))).toBe(true);
  });

  it("fails on any one check", () => {
    expect(passedAll(scoreRun(single, [turn([script(10)], ["writeScript", "setDetails"])]))).toBe(false);
  });
});

function run(model: string, brief: string, passed: boolean, usd: number | null, seconds = 10): RunResult {
  const ok = { pass: true, detail: "" };
  return {
    model,
    brief,
    sample: 0,
    checks: {
      length: ok,
      pacing: { ...ok, issues: 0 },
      markup: { ...ok, malformed: 0 },
      tools: passed ? ok : { pass: false, detail: "t1 missing makeCover" },
      errors: ok,
      countdown: brief === "sleep-countdown" ? ok : null,
    },
    passed,
    cost: usd === null ? { usd: null, source: "unknown" } : { usd, source: model.startsWith("anthropic/") ? "list-price" : "gateway" },
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
    seconds,
    judge: null,
  };
}

describe("summarize / cheapestPassing", () => {
  const runs = [
    run("anthropic/claude-sonnet-5.5", "sleep-countdown", true, 0.05, 30),
    run("anthropic/claude-sonnet-5.5", "box-breathing", true, 0.04, 20),
    run("anthropic/claude-haiku-5.5", "sleep-countdown", true, 0.002),
    run("anthropic/claude-haiku-5.5", "box-breathing", false, 0.002),
    run("openai/gpt-5.4-nano", "sleep-countdown", true, 0.01),
    run("openai/gpt-5.4-nano", "box-breathing", true, 0.01),
  ];

  it("counts briefs passed, total cost and mean seconds per model", () => {
    expect(summarize(runs)[0]).toEqual({
      model: "anthropic/claude-sonnet-5.5",
      briefs: 2,
      briefsPassed: 2,
      runs: 2,
      runsPassed: 2,
      totalCost: 0.09,
      meanSeconds: 25,
    });
    expect(summarize(runs)[1].briefsPassed).toBe(1);
  });

  it("names the cheapest model that passes everything, no partial credit", () => {
    expect(cheapestPassing(summarize(runs))?.model).toBe("openai/gpt-5.4-nano");
  });

  it("fails a brief when any of its samples fails", () => {
    const sampled = [run("m/a", "b", true, 0.01), { ...run("m/a", "b", false, 0.01), sample: 1 }];
    expect(summarize(sampled)[0]).toMatchObject({ briefsPassed: 0, runsPassed: 1 });
    expect(cheapestPassing(summarize(sampled))).toBeNull();
  });

  it("prefers a known cost, and names an unknown-cost model only when it alone passes", () => {
    const unknown = [run("x/unknown", "b", true, null), run("anthropic/claude-sonnet-5.5", "b", true, 0.5)];
    expect(cheapestPassing(summarize(unknown))?.model).toBe("anthropic/claude-sonnet-5.5");
    expect(summarize(unknown)[0].totalCost).toBeNull();
    expect(cheapestPassing(summarize([run("x/unknown", "b", true, null)]))?.model).toBe("x/unknown");
  });

  it("is null when nothing passes", () => {
    expect(cheapestPassing(summarize([run("m/a", "b", false, 0.01)]))).toBeNull();
  });
});

describe("renderReport", () => {
  const runs = [
    run("anthropic/claude-sonnet-5.5", "sleep-countdown", true, 0.0512, 41.3),
    run("anthropic/claude-sonnet-5.5", "box-breathing", true, 0.0391, 28.4),
    run("anthropic/claude-haiku-5.5", "sleep-countdown", true, 0.0021, 12.9),
    { ...run("anthropic/claude-haiku-5.5", "box-breathing", false, 0.0019, 10.2), checks: { ...run("x", "y", false, 0).checks, pacing: { pass: false, detail: "", issues: 2 } } },
    { ...run("openai/gpt-5.4-nano", "sleep-countdown", true, null, 15.0), judge: { score: 4, reason: "calm" } },
    run("openai/gpt-5.4-nano", "box-breathing", true, null, 14.1),
  ];

  it("renders the table, the per-model summary and the verdict", () => {
    const report = renderReport(runs, true);
    expect(report).toContain("| model | brief | length | pacing | markup | tools | errors | countdown | pass | judge | cost | seconds |");
    expect(report).toContain("| anthropic/claude-haiku-5.5 | box-breathing | ✓ | ✗ 2 | ✓ | ✗ | ✓ | – | ✗ | – | $0.0019* | 10.2 |");
    expect(report).toContain("| openai/gpt-5.4-nano | sleep-countdown | ✓ | ✓ 0 | ✓ | ✓ | ✓ | ✓ | ✓ | 4 | unknown | 15.0 |");
    expect(report).toContain("| anthropic/claude-haiku-5.5 | 1/2 | 1/2 | $0.0040 | 11.6 |");
    expect(report).toContain("| openai/gpt-5.4-nano | 2/2 | 2/2 | unknown | 14.6 |");
    expect(report).toContain("Cheapest model passing every hard check on every brief: **anthropic/claude-sonnet-5.5** ($0.0903)");
  });

  it("says none when no model passes", () => {
    expect(renderReport([run("m/a", "b", false, 0.01)], false)).toContain("every brief: **none**");
  });
});

describe("parseJudgeReply", () => {
  it("reads the score and a one-line reason", () => {
    expect(parseJudgeReply("SCORE: 4\nREASON: Gentle and unhurried.")).toEqual({ score: 4, reason: "Gentle and unhurried." });
  });

  it("is null when the reply has no 1-5 score", () => {
    expect(parseJudgeReply("I think it is lovely")).toBeNull();
    expect(parseJudgeReply("SCORE: 9")).toBeNull();
  });
});
