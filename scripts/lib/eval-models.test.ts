import { describe, expect, it } from "vitest";
import type { LanguageModelUsage } from "ai";
import { studioProviderOptions } from "../../src/lib/chat/model";
import { evalSettings, hasGatewayCredential, runCost, selectCost, tokensOf } from "./eval-models";

function usage(input: number, output: number, cacheRead = 0, cacheWrite = 0): LanguageModelUsage {
  return {
    inputTokens: input + cacheRead + cacheWrite,
    inputTokenDetails: { noCacheTokens: input, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite },
    outputTokens: output,
    outputTokenDetails: { textTokens: output, reasoningTokens: 7 },
    totalTokens: input + cacheRead + cacheWrite + output,
  };
}

describe("evalSettings", () => {
  it("runs a studio model exactly as production, in any spelling", () => {
    for (const id of ["anthropic/claude-sonnet-5.5", "claude-sonnet-5-5", "anthropic/claude-sonnet-5-5"]) {
      const settings = evalSettings(id);
      expect(settings.modelId).toBe("anthropic/claude-sonnet-5.5");
      expect(settings.studioModel).toBe("anthropic/claude-sonnet-5.5");
      expect(settings.providerOptions).toEqual(studioProviderOptions("anthropic/claude-sonnet-5.5"));
      expect(settings.systemProviderOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } });
      expect(settings.narrowTools).toBe(false);
    }
    expect(evalSettings("anthropic/claude-sonnet-5").narrowTools).toBe(true);
  });

  it("gives an OpenAI model no Anthropic options, no routing pin and one tool per step", () => {
    const settings = evalSettings("openai/gpt-5.4-nano");
    expect(settings.studioModel).toBeNull();
    expect(settings.providerOptions).toEqual({ openai: { parallelToolCalls: false } });
    expect(settings.systemProviderOptions).toBeUndefined();
  });

  it("gives any other provider nothing at all", () => {
    const settings = evalSettings("google/gemini-3-flash");
    expect(settings.providerOptions).toEqual({});
    expect(settings.systemProviderOptions).toBeUndefined();
  });

  it("has no one-tool-per-step switch for Gemini 4 either (none in the installed SDK)", () => {
    for (const model of ["google/gemini-4-argon", "google/gemini-4-neon"]) {
      expect(evalSettings(model).providerOptions).toEqual({});
    }
  });

  it("keeps an unmeasured Anthropic model on Anthropic with the cache breakpoint, but no thinking or effort", () => {
    const settings = evalSettings("anthropic/claude-opus-5.5");
    expect(settings.studioModel).toBeNull();
    expect(settings.providerOptions).toEqual({ gateway: { only: ["anthropic"] } });
    expect(settings.systemProviderOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } });
  });

  it("rejects an id that is not provider/model", () => {
    expect(() => evalSettings("gpt-5")).toThrow(/not a Gateway model id/);
  });
});

describe("selectCost", () => {
  it("takes the Gateway's cost when it is above zero", () => {
    expect(selectCost(0.012, 0.02)).toEqual({ usd: 0.012, source: "gateway" });
    expect(selectCost(0.012, null)).toEqual({ usd: 0.012, source: "gateway" });
  });

  it("falls back to list price when the Gateway reports 0 (Anthropic on BYOK) or nothing", () => {
    expect(selectCost(0, 0.02)).toEqual({ usd: 0.02, source: "list-price" });
    expect(selectCost(null, 0.02)).toEqual({ usd: 0.02, source: "list-price" });
  });

  it("is unknown, never 0, with neither", () => {
    expect(selectCost(0, null)).toEqual({ usd: null, source: "unknown" });
    expect(selectCost(null, null)).toEqual({ usd: null, source: "unknown" });
  });
});

describe("runCost", () => {
  it("prices a studio model's BYOK run from its tokens", () => {
    const cost = runCost("anthropic/claude-haiku-5.5", [
      { usage: usage(1e6, 0), gatewayCostUsd: 0 },
      { usage: usage(0, 1e6), gatewayCostUsd: 0 },
    ]);
    expect(cost.source).toBe("list-price");
    expect(cost.usd).toBeCloseTo(0.6);
  });

  it("sums the Gateway's costs over turns", () => {
    const cost = runCost(null, [
      { usage: usage(10, 10), gatewayCostUsd: 0.001 },
      { usage: usage(10, 10), gatewayCostUsd: 0.002 },
    ]);
    expect(cost.source).toBe("gateway");
    expect(cost.usd).toBeCloseTo(0.003);
  });

  it("is unknown for another provider's model the Gateway reports 0 for", () => {
    expect(runCost(null, [{ usage: usage(10, 10), gatewayCostUsd: 0 }])).toEqual({ usd: null, source: "unknown" });
  });
});

describe("tokensOf", () => {
  it("sums each kind over turns and skips turns without usage", () => {
    expect(tokensOf([usage(100, 50, 20, 5), null, usage(1, 1)])).toEqual({
      input: 126,
      output: 51,
      cacheRead: 20,
      cacheWrite: 5,
      reasoning: 14,
    });
  });
});

describe("hasGatewayCredential", () => {
  it("accepts an API key or an OIDC token, not blanks", () => {
    expect(hasGatewayCredential({ AI_GATEWAY_API_KEY: "k" })).toBe(true);
    expect(hasGatewayCredential({ VERCEL_OIDC_TOKEN: "t" })).toBe(true);
    expect(hasGatewayCredential({ AI_GATEWAY_API_KEY: " ", VERCEL_OIDC_TOKEN: "" })).toBe(false);
    expect(hasGatewayCredential({})).toBe(false);
  });
});
