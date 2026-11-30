import { describe, expect, it, vi } from "vitest";
import type { LanguageModelUsage } from "ai";
import {
  DEFAULT_STUDIO_MODEL,
  STUDIO_MODELS,
  anthropicModelId,
  gatewayRouting,
  gatewayCost,
  gatewayModelId,
  narrowsToolsForAudio,
  studioModel,
  studioProviderOptions,
  usageCost,
  usageLogLine,
} from "./model";

function usage(input: number, cacheRead: number, cacheWrite: number, output: number): LanguageModelUsage {
  return {
    inputTokens: input + cacheRead + cacheWrite,
    inputTokenDetails: { noCacheTokens: input, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite },
    outputTokens: output,
    outputTokenDetails: { textTokens: output, reasoningTokens: 0 },
    totalTokens: input + cacheRead + cacheWrite + output,
  };
}

describe("studioModel", () => {
  it("defaults to Sonnet 5", () => {
    expect(studioModel(undefined)).toBe("anthropic/claude-sonnet-5");
    expect(studioModel("")).toBe(DEFAULT_STUDIO_MODEL);
  });

  it("maps the bare Anthropic ids production sets today to Gateway ids", () => {
    expect(studioModel("claude-sonnet-5")).toBe("anthropic/claude-sonnet-5");
    expect(studioModel("claude-sonnet-5-5")).toBe("anthropic/claude-sonnet-5.5");
    expect(studioModel("claude-haiku-5-5")).toBe("anthropic/claude-haiku-5.5");
  });

  it("takes a Gateway id as written, or with the version hyphenated", () => {
    for (const model of STUDIO_MODELS) expect(studioModel(model)).toBe(model);
    expect(studioModel("anthropic/claude-sonnet-5-5")).toBe("anthropic/claude-sonnet-5.5");
    expect(studioModel("anthropic/claude-haiku-5-5")).toBe("anthropic/claude-haiku-5.5");
  });

  it("falls back on an unknown value instead of failing the turn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(studioModel("claude-sonet-5-5")).toBe(DEFAULT_STUDIO_MODEL);
    // Production takes only the measured models, not any Gateway model.
    expect(studioModel("openai/gpt-5.5")).toBe(DEFAULT_STUDIO_MODEL);
    // Object.prototype's keys are not aliases.
    expect(studioModel("constructor")).toBe(DEFAULT_STUDIO_MODEL);
    expect(studioModel("toString")).toBe(DEFAULT_STUDIO_MODEL);
    expect(warn).toHaveBeenCalledTimes(4);
    warn.mockRestore();
  });
});

describe("gatewayModelId", () => {
  it("resolves studio models in any spelling and passes other provider/model ids through", () => {
    expect(gatewayModelId("claude-sonnet-5-5")).toBe("anthropic/claude-sonnet-5.5");
    expect(gatewayModelId("anthropic/claude-haiku-5.5")).toBe("anthropic/claude-haiku-5.5");
    expect(gatewayModelId("openai/gpt-5.5")).toBe("openai/gpt-5.5");
    expect(gatewayModelId("google/gemini-3.8-flash")).toBe("google/gemini-3.8-flash");
  });

  it("rejects a value that is not provider/model", () => {
    expect(() => gatewayModelId("gpt-5.5")).toThrow();
    expect(() => gatewayModelId("")).toThrow();
    expect(() => gatewayModelId("constructor")).toThrow();
  });
});

describe("gatewayRouting", () => {
  it("pins an Anthropic model to Anthropic itself", () => {
    expect(gatewayRouting("anthropic/claude-sonnet-5.5")).toEqual({ only: ["anthropic"] });
    expect(gatewayRouting("anthropic/claude-opus-5.5")).toEqual({ only: ["anthropic"] });
  });

  it("leaves another provider's model to the Gateway's routing", () => {
    expect(gatewayRouting("openai/gpt-5.5")).toBeUndefined();
    expect(gatewayRouting("google/gemini-3.8-flash")).toBeUndefined();
  });
});

describe("anthropicModelId", () => {
  it("gives Anthropic's own id for the direct scripts", () => {
    expect(anthropicModelId("anthropic/claude-sonnet-5")).toBe("claude-sonnet-5");
    expect(anthropicModelId("anthropic/claude-sonnet-5.5")).toBe("claude-sonnet-5-5");
    expect(anthropicModelId("anthropic/claude-haiku-5.5")).toBe("claude-haiku-5-5");
  });
});

describe("studioProviderOptions", () => {
  it("sets low effort and adaptive thinking explicitly on every model", () => {
    for (const model of STUDIO_MODELS) {
      expect(studioProviderOptions(model).anthropic).toMatchObject({
        thinking: { type: "adaptive" },
        effort: "low",
        disableParallelToolUse: true,
      });
    }
  });

  it("keeps every model on Anthropic itself, not Bedrock or Vertex", () => {
    for (const model of STUDIO_MODELS) {
      expect(studioProviderOptions(model).gateway).toEqual({ only: ["anthropic"] });
    }
  });

  it("asks for the refusal fallback on Sonnet 5.5 only", () => {
    expect(studioProviderOptions("anthropic/claude-sonnet-5.5").anthropic).toHaveProperty("fallbacks", "default");
    expect(studioProviderOptions("anthropic/claude-sonnet-5").anthropic).not.toHaveProperty("fallbacks");
    expect(studioProviderOptions("anthropic/claude-haiku-5.5").anthropic).not.toHaveProperty("fallbacks");
  });
});

describe("narrowsToolsForAudio", () => {
  it("keeps the tool list fixed on models that bind thinking to it", () => {
    expect(narrowsToolsForAudio("anthropic/claude-sonnet-5")).toBe(true);
    expect(narrowsToolsForAudio("anthropic/claude-sonnet-5.5")).toBe(false);
    expect(narrowsToolsForAudio("anthropic/claude-haiku-5.5")).toBe(false);
  });
});

describe("usageCost", () => {
  it("prices uncached input, cache writes, cache reads and output separately", () => {
    // 1M of each on Sonnet: $2 + $2.50 + $0.20 + $10.
    expect(usageCost("anthropic/claude-sonnet-5", usage(1e6, 1e6, 1e6, 1e6))).toBeCloseTo(14.7);
    expect(usageCost("anthropic/claude-sonnet-5.5", usage(1e6, 1e6, 1e6, 1e6))).toBeCloseTo(14.7);
    // Haiku 5.5 is a twentieth of that.
    expect(usageCost("anthropic/claude-haiku-5.5", usage(1e6, 1e6, 1e6, 1e6))).toBeCloseTo(0.735);
  });
});

describe("gatewayCost", () => {
  it("sums the Gateway's per-call cost over a turn's steps", () => {
    const steps = [
      { providerMetadata: { gateway: { cost: "0.0045405" } } },
      { providerMetadata: { gateway: { cost: "0.001" }, anthropic: {} } },
    ];
    expect(gatewayCost(steps)).toBeCloseTo(0.0055405);
  });

  it("is null when no step reports one", () => {
    expect(gatewayCost([])).toBeNull();
    expect(gatewayCost([{ providerMetadata: { anthropic: {} } }, {}])).toBeNull();
    expect(gatewayCost([{ providerMetadata: { gateway: { cost: "n/a" } } }])).toBeNull();
  });
});

describe("usageLogLine", () => {
  it("keeps list-price cost and adds the Gateway's", () => {
    const line = usageLogLine("anthropic/claude-sonnet-5.5", usage(1000, 0, 0, 100), [
      { providerMetadata: { gateway: { cost: "0.003" } } },
    ]);
    expect(line).toMatchObject({ model: "anthropic/claude-sonnet-5.5", steps: 1, costUsd: 0.003, gatewayCostUsd: 0.003 });
    expect(usageLogLine("anthropic/claude-sonnet-5", usage(1, 0, 0, 1), []).gatewayCostUsd).toBeNull();
  });
});
