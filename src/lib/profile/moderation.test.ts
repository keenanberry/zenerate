import { afterEach, describe, expect, it, vi } from "vitest";

const oidc = vi.hoisted(() => ({ token: vi.fn() }));
vi.mock("@vercel/oidc", () => ({ getVercelOidcToken: oidc.token }));

import {
  MODERATION_MODEL,
  MODERATION_URL,
  gatewayCredential,
  getDailyAvatarUploadLimit,
  moderateImage,
} from "./moderation";

const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);

function reply(result: unknown, status = 200) {
  return vi.fn(async () => new Response(JSON.stringify({ results: [result] }), { status })) as unknown as typeof fetch;
}

const clean = { flagged: false, categories: { sexual: false }, category_scores: { sexual: 0.001, "sexual/minors": 0 } };

afterEach(() => vi.unstubAllEnvs());

describe("moderateImage", () => {
  it("sends the image as a data URL to the Gateway's moderation endpoint, with the credential", async () => {
    const fetchImpl = reply(clean);
    expect(await moderateImage(BYTES, "image/jpeg", "tok", fetchImpl)).toEqual({ outcome: "allowed" });
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(MODERATION_URL);
    expect(url).toBe("https://ai-gateway.vercel.sh/v1/moderations");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe(MODERATION_MODEL);
    expect(body.model).toBe("omni-moderation-latest");
    expect(body.input).toEqual([
      { type: "image_url", image_url: { url: `data:image/jpeg;base64,${Buffer.from(BYTES).toString("base64")}` } },
    ]);
  });

  it("rejects a flagged image, naming the categories", async () => {
    const result = await moderateImage(
      BYTES,
      "image/webp",
      "tok",
      reply({ flagged: true, categories: { violence: true, sexual: false }, category_scores: { violence: 0.9 } }),
    );
    expect(result).toEqual({ outcome: "rejected", categories: ["violence"] });
  });

  it("rejects on a sexual/minors score above a very low line, even unflagged", async () => {
    const result = await moderateImage(
      BYTES,
      "image/webp",
      "tok",
      reply({ flagged: false, categories: {}, category_scores: { "sexual/minors": 0.02 } }),
    );
    expect(result).toEqual({ outcome: "rejected", categories: ["sexual/minors"] });
  });

  it("rejects on a sexual score well below the model's own flagging point", async () => {
    const result = await moderateImage(
      BYTES,
      "image/webp",
      "tok",
      reply({ flagged: false, categories: {}, category_scores: { sexual: 0.25 } }),
    );
    expect(result).toEqual({ outcome: "rejected", categories: ["sexual"] });
  });

  it("is an error, never an approval, on a failed status, a bad body, a network failure or a timeout", async () => {
    expect(await moderateImage(BYTES, "image/webp", "tok", reply(clean, 500))).toMatchObject({ outcome: "error" });
    const html = vi.fn(async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch;
    expect(await moderateImage(BYTES, "image/webp", "tok", html)).toMatchObject({ outcome: "error" });
    const empty = vi.fn(async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
    expect(await moderateImage(BYTES, "image/webp", "tok", empty)).toMatchObject({ outcome: "error" });
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await moderateImage(BYTES, "image/webp", "tok", down)).toMatchObject({ outcome: "error" });
    const slow = vi.fn(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    }) as unknown as typeof fetch;
    expect(await moderateImage(BYTES, "image/webp", "tok", slow)).toEqual({ outcome: "error", detail: "timed out" });
  });
});

describe("gatewayCredential", () => {
  it("prefers AI_GATEWAY_API_KEY, then the OIDC token, else null", async () => {
    vi.stubEnv("AI_GATEWAY_API_KEY", "key");
    expect(await gatewayCredential()).toBe("key");
    expect(oidc.token).not.toHaveBeenCalled();

    vi.stubEnv("AI_GATEWAY_API_KEY", "");
    oidc.token.mockResolvedValueOnce("oidc");
    expect(await gatewayCredential()).toBe("oidc");

    oidc.token.mockRejectedValueOnce(new Error("no token"));
    expect(await gatewayCredential()).toBeNull();
  });
});

describe("getDailyAvatarUploadLimit", () => {
  it("is 10 a day unless PER_USER_DAILY_AVATAR_UPLOADS says otherwise", () => {
    vi.stubEnv("PER_USER_DAILY_AVATAR_UPLOADS", "");
    expect(getDailyAvatarUploadLimit()).toBe(10);
    vi.stubEnv("PER_USER_DAILY_AVATAR_UPLOADS", "4");
    expect(getDailyAvatarUploadLimit()).toBe(4);
  });
});
