/**
 * How scripts/eval-studio.ts calls each model, and how it prices a run. Pure,
 * so scripts/lib/eval-models.test.ts covers it without a Gateway.
 */
import type { LanguageModelUsage } from "ai";
import {
  gatewayModelId,
  gatewayRouting,
  narrowsToolsForAudio,
  STUDIO_MODELS,
  studioProviderOptions,
  usageCost,
  type StudioModel,
} from "../../src/lib/chat/model";
import type { ReplaySettings } from "./studio-replay";

function asStudioModel(id: string): StudioModel | null {
  return (STUDIO_MODELS as readonly string[]).includes(id) ? (id as StudioModel) : null;
}

/**
 * The settings a model is evaluated with.
 *
 * - A studio model (src/lib/chat/model.ts STUDIO_MODELS, in any spelling)
 *   runs exactly as production runs it: studioProviderOptions, the system
 *   prompt's cache breakpoint and narrowsToolsForAudio.
 * - Any other model gets no Anthropic options (no thinking, effort,
 *   disableParallelToolUse or fallbacks) and only the routing gatewayRouting
 *   gives it, which pins an Anthropic model to Anthropic (BYOK) and leaves
 *   every other provider to the Gateway. The system-prompt cacheControl is
 *   kept for Anthropic models only.
 * - OpenAI models are asked for one tool call per step, as the studio's
 *   models are: in parallel, setDetails can run before the writeScript that
 *   creates the meditation. Options travel under the provider's own name
 *   through the Gateway (node_modules/@ai-sdk/gateway/docs/00-ai-gateway.mdx,
 *   "Provider-Specific Options"), and `parallelToolCalls` is the provider
 *   option that controls it (node_modules/ai/docs/03-ai-sdk-core/
 *   15-tools-and-tool-calling.mdx, under toolCallConcurrency). No other
 *   provider gets a switch: the AI SDK docs installed here name none.
 *   Google was checked again for ZEN-19: @ai-sdk/gateway's docs name no
 *   Google option for it, and @ai-sdk/google is not installed, so Gemini
 *   models still may call setDetails alongside writeScript. The SDK's
 *   `toolCallConcurrency: 1` is not that switch: it runs calls one at a time
 *   after the model has already made them all in one step, so it changes
 *   what the harness does, not what the model does, and production does
 *   not run with it.
 */
export function evalSettings(model: string): ReplaySettings {
  const modelId = gatewayModelId(model);
  const studio = asStudioModel(modelId);
  if (studio) {
    return {
      modelId,
      studioModel: studio,
      providerOptions: studioProviderOptions(studio),
      systemProviderOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
      narrowTools: narrowsToolsForAudio(studio),
    };
  }
  const routing = gatewayRouting(modelId);
  const provider = modelId.split("/")[0];
  return {
    modelId,
    studioModel: null,
    providerOptions: {
      ...(routing && { gateway: routing }),
      ...(provider === "openai" && { openai: { parallelToolCalls: false } }),
    },
    ...(provider === "anthropic" && {
      systemProviderOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    }),
    // prepareStudioStep's default, as the route had before task 47.
    narrowTools: true,
  };
}

export type CostSource = "gateway" | "list-price" | "unknown";
export type Cost = { usd: number | null; source: CostSource };

/**
 * A run's cost and where the number came from. The Gateway's reported cost
 * wins when it is above zero; it reports 0 for Anthropic models on BYOK
 * (the key is billed by Anthropic, not the Gateway), so those fall back to
 * the token counts at Anthropic list price (usageCost). A model with neither
 * is "unknown", never 0.
 */
export function selectCost(gatewayUsd: number | null, listPriceUsd: number | null): Cost {
  if (gatewayUsd !== null && gatewayUsd > 0) return { usd: gatewayUsd, source: "gateway" };
  if (listPriceUsd !== null) return { usd: listPriceUsd, source: "list-price" };
  return { usd: null, source: "unknown" };
}

/** Token counts summed over a run's turns. */
export type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number };

export function tokensOf(usages: readonly (LanguageModelUsage | null)[]): Tokens {
  const total: Tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
  for (const usage of usages) {
    if (!usage) continue;
    total.input += usage.inputTokens ?? 0;
    total.output += usage.outputTokens ?? 0;
    total.cacheRead += usage.inputTokenDetails?.cacheReadTokens ?? 0;
    total.cacheWrite += usage.inputTokenDetails?.cacheWriteTokens ?? 0;
    total.reasoning += usage.outputTokenDetails?.reasoningTokens ?? 0;
  }
  return total;
}

/**
 * A run's cost from its turns: the Gateway's reported costs summed, and the
 * list price summed when the model has one (the studio models only).
 */
export function runCost(
  studioModel: StudioModel | null,
  turns: readonly { usage: LanguageModelUsage | null; gatewayCostUsd: number | null }[],
): Cost {
  const reported = turns.map((t) => t.gatewayCostUsd).filter((c): c is number => c !== null);
  const gatewayUsd = reported.length > 0 ? reported.reduce((a, b) => a + b, 0) : null;
  const listPriceUsd = studioModel
    ? turns.reduce((sum, t) => sum + (t.usage ? usageCost(studioModel, t.usage) : 0), 0)
    : null;
  return selectCost(gatewayUsd, listPriceUsd);
}

/** Whether a Gateway credential is set: AI_GATEWAY_API_KEY or a pulled VERCEL_OIDC_TOKEN. */
export function hasGatewayCredential(env: Record<string, string | undefined>): boolean {
  return Boolean(env.AI_GATEWAY_API_KEY?.trim() || env.VERCEL_OIDC_TOKEN?.trim());
}
