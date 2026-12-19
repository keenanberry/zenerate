import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetUser, rpc, transcribe, models } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  rpc: vi.fn(),
  transcribe: vi.fn(),
  models: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mockGetUser } }),
}));
vi.mock("@/lib/supabase/service-role", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("ai", () => ({
  experimental_transcribe: transcribe,
  gateway: {
    transcriptionModel: (id: string) => {
      models.push(id);
      return { id };
    },
  },
}));

import { POST } from "./route";

function request(audio?: Blob) {
  const body = new FormData();
  if (audio) body.append("audio", audio, "request");
  return new Request("http://localhost/api/transcribe", { method: "POST", body });
}

const clip = () => new Blob([new Uint8Array([1, 2, 3])], { type: "audio/webm" });

beforeEach(() => {
  vi.clearAllMocks();
  models.length = 0;
  delete process.env.QUOTA_EXEMPT_USER_IDS;
  mockGetUser.mockResolvedValue({ data: { user: { id: "user-1" } } });
  rpc.mockResolvedValue({ data: "slot-1", error: null });
  transcribe.mockResolvedValue({ text: " A calm body scan for sleep. " });
});

describe("POST /api/transcribe", () => {
  it("refuses a signed-out visitor before anything else", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } });
    const res = await POST(request(clip()));
    expect(res.status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("returns the transcript through the Gateway model, trimmed", async () => {
    const res = await POST(request(clip()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "A calm body scan for sleep." });
    expect(models).toEqual(["openai/gpt-4o-mini-transcribe"]);
    expect(rpc).toHaveBeenCalledWith("reserve_transcription", {
      p_user_id: "user-1",
      p_per_user_cap: 60,
      p_global_cap: 3000,
    });
  });

  it("needs an audio clip", async () => {
    expect((await POST(request())).status).toBe(400);
    expect((await POST(request(new Blob([], { type: "audio/webm" })))).status).toBe(400);
  });

  it("refuses something that is not audio", async () => {
    const res = await POST(request(new Blob(["hi"], { type: "text/plain" })));
    expect(res.status).toBe(415);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("refuses a clip over the size limit", async () => {
    const big = new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: "audio/webm" });
    expect((await POST(request(big))).status).toBe(413);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("answers the per-user cap with its code, and calls no model", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "quota_exceeded" } });
    const res = await POST(request(clip()));
    expect(res.status).toBe(429);
    expect((await res.json()).code).toBe("daily_transcription_limit");
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("answers the global cap with a 503", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "global_cap_reached" } });
    expect((await POST(request(clip()))).status).toBe(503);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("gives the slot back when the model fails", async () => {
    transcribe.mockRejectedValue(new Error("gateway down"));
    const res = await POST(request(clip()));
    expect(res.status).toBe(502);
    expect(rpc).toHaveBeenLastCalledWith("release_transcription", { p_id: "slot-1" });
  });

  it("lets an exempt account past the caps", async () => {
    process.env.QUOTA_EXEMPT_USER_IDS = "user-1";
    const res = await POST(request(clip()));
    expect(res.status).toBe(200);
    expect(rpc).not.toHaveBeenCalled();
  });
});
