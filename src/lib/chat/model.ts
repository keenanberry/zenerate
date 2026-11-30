import type { LanguageModelUsage } from "ai";

/**
 * The models the studio has been measured on (task 47), as AI Gateway ids.
 * The route and scripts/measure-studio-rewrites.ts both read the model and
 * its settings from here, so a measurement runs exactly what production
 * runs. Gateway slugs write the version with a dot (`claude-sonnet-5.5`),
 * where Anthropic's own ids use a hyphen (`claude-sonnet-5-5`).
 */
export const STUDIO_MODELS = [
  "anthropic/claude-sonnet-5",
  "anthropic/claude-sonnet-5.5",
  "anthropic/claude-haiku-5.5",
] as const;

export type StudioModel = (typeof STUDIO_MODELS)[number];

export const DEFAULT_STUDIO_MODEL: StudioModel = "anthropic/claude-sonnet-5";

/** Anthropic's own id for each, for the scripts that call Anthropic directly. */
const ANTHROPIC_IDS: Record<StudioModel, string> = {
  "anthropic/claude-sonnet-5": "claude-sonnet-5",
  "anthropic/claude-sonnet-5.5": "claude-sonnet-5-5",
  "anthropic/claude-haiku-5.5": "claude-haiku-5-5",
};

/**
 * Other spellings `STUDIO_MODEL` may hold: the bare Anthropic ids production
 * set before the Gateway (`STUDIO_MODEL=claude-sonnet-5-5`), and the same
 * with a provider prefix.
 */
const ALIASES: Record<string, StudioModel> = Object.fromEntries(
  STUDIO_MODELS.flatMap((model) => [
    [ANTHROPIC_IDS[model], model],
    [`anthropic/${ANTHROPIC_IDS[model]}`, model],
  ]),
);

function isStudioModel(value: string): value is StudioModel {
  return (STUDIO_MODELS as readonly string[]).includes(value);
}

/**
 * `STUDIO_MODEL` overrides the default, as a Gateway id or Anthropic's bare
 * id. An unknown value falls back to the default with a warning rather than
 * failing every chat turn on a typo.
 */
export function studioModel(env: string | undefined = process.env.STUDIO_MODEL): StudioModel {
  if (env === undefined || env === "") return DEFAULT_STUDIO_MODEL;
  if (isStudioModel(env)) return env;
  if (Object.hasOwn(ALIASES, env)) return ALIASES[env];
  console.warn(
    `[chat] STUDIO_MODEL "${env}" is not one of ${STUDIO_MODELS.join(", ")}; using ${DEFAULT_STUDIO_MODEL}`,
  );
  return DEFAULT_STUDIO_MODEL;
}

/**
 * Any Gateway model, for comparing models outside production (the evals):
 * a studio model in any spelling resolves as studioModel does, and any other
 * `provider/model` passes through as written. Production reads studioModel,
 * which accepts only the measured three.
 */
export function gatewayModelId(value: string): string {
  if (isStudioModel(value)) return value;
  if (Object.hasOwn(ALIASES, value)) return ALIASES[value];
  if (/^[a-z0-9-]+\/[^/\s]+$/i.test(value)) return value;
  throw new Error(`"${value}" is not a Gateway model id (provider/model)`);
}

/** Anthropic's own id, for scripts that call Anthropic without the Gateway. */
export function anthropicModelId(model: StudioModel): string {
  return ANTHROPIC_IDS[model];
}

/**
 * Gateway routing for a model. An Anthropic model is served by Anthropic
 * itself: the Gateway can also serve one from Bedrock or Vertex, which bill
 * outside the BYOK key and lack Anthropic-only behaviour (the server-side
 * refusal fallback, thinking bound to the tool list). Any other provider's
 * model (the evals) routes as the Gateway chooses.
 */
export function gatewayRouting(modelId: string): { only: string[] } | undefined {
  return modelId.startsWith("anthropic/") ? { only: ["anthropic"] } : undefined;
}

/**
 * Provider options for a studio turn. Anthropic's travel under the same
 * `anthropic` key through the Gateway: the Gateway provider sends the call's
 * providerOptions as they are, and the Gateway hands them to Anthropic.
 *
 * - Anthropic only (gatewayRouting).
 * - Adaptive thinking at low effort, set on purpose: omitting `thinking` runs
 *   adaptive anyway on all three, and Haiku 5.5 defaults to `medium` effort.
 *   Low keeps the structural planning a script needs (arc, silence budget)
 *   without a long pause before the canvas starts filling.
 * - One tool per step. In parallel, setDetails can run before the
 *   writeScript that creates the meditation it writes to.
 * - Sonnet 5.5 gets the server-side refusal fallback. Haiku 5.5 has none,
 *   and Sonnet 5 is the fallback target itself.
 */
export function studioProviderOptions(model: StudioModel) {
  const routing = gatewayRouting(model);
  return {
    ...(routing && { gateway: routing }),
    anthropic: {
      thinking: { type: "adaptive" as const },
      effort: "low" as const,
      disableParallelToolUse: true,
      ...(model === "anthropic/claude-sonnet-5.5" && { fallbacks: "default" as const }),
    },
  };
}

/**
 * Whether the "Make the audio" step may narrow the tools to offerAudio.
 * Sonnet 5.5 and Haiku 5.5 bind each thinking block to the `tools` list it
 * was made with, and a shorter list on that step is a history edit: a 400
 * wherever the check is enforced (accounts created on or after 2026-08-31).
 */
export function narrowsToolsForAudio(model: StudioModel): boolean {
  return model === "anthropic/claude-sonnet-5";
}

/** USD per million tokens, Anthropic list prices (prompts under 100K tokens). */
const PRICES: Record<StudioModel, { input: number; output: number; cacheWrite: number; cacheRead: number }> = {
  "anthropic/claude-sonnet-5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.2 },
  "anthropic/claude-sonnet-5.5": { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.2 },
  "anthropic/claude-haiku-5.5": { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
};

/** What a turn cost in dollars at list price, from `streamText`'s total usage. */
export function usageCost(model: StudioModel, usage: LanguageModelUsage): number {
  const price = PRICES[model];
  const cacheRead = usage.inputTokenDetails.cacheReadTokens ?? 0;
  const cacheWrite = usage.inputTokenDetails.cacheWriteTokens ?? 0;
  const uncached =
    usage.inputTokenDetails.noCacheTokens ?? (usage.inputTokens ?? 0) - cacheRead - cacheWrite;
  return (
    (uncached * price.input +
      cacheWrite * price.cacheWrite +
      cacheRead * price.cacheRead +
      (usage.outputTokens ?? 0) * price.output) /
    1_000_000
  );
}

type StepMetadata = { providerMetadata?: Record<string, Record<string, unknown> | undefined> };

/**
 * What the Gateway says a turn cost, in dollars: the sum of
 * `providerMetadata.gateway.cost` over its steps, which the Gateway sends on
 * each model call as a decimal string. Null when no step carries one (a call
 * that never reached the Gateway, or a test model).
 */
export function gatewayCost(steps: readonly StepMetadata[]): number | null {
  let total: number | null = null;
  for (const step of steps) {
    const cost = step.providerMetadata?.gateway?.cost;
    if ((typeof cost === "string" || typeof cost === "number") && Number.isFinite(Number(cost))) {
      total = (total ?? 0) + Number(cost);
    }
  }
  return total;
}

/**
 * One log line per turn, so real cost per meditation can be read from the
 * logs: `costUsd` at list price from the token counts, and `gatewayCostUsd`
 * as the Gateway reported it.
 */
export function usageLogLine(
  model: StudioModel,
  usage: LanguageModelUsage,
  steps: readonly StepMetadata[],
) {
  const reported = gatewayCost(steps);
  return {
    model,
    steps: steps.length,
    inputTokens: usage.inputTokens ?? 0,
    cacheReadTokens: usage.inputTokenDetails.cacheReadTokens ?? 0,
    cacheWriteTokens: usage.inputTokenDetails.cacheWriteTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    reasoningTokens: usage.outputTokenDetails.reasoningTokens ?? 0,
    costUsd: Math.round(usageCost(model, usage) * 1e5) / 1e5,
    gatewayCostUsd: reported === null ? null : Math.round(reported * 1e5) / 1e5,
  };
}
