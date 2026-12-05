import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const h = vi.hoisted(() => ({
  getUser: vi.fn(),
  rpc: vi.fn(),
  profileRead: vi.fn(),
  profileUpdate: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  credential: vi.fn(),
  moderate: vi.fn(),
  /** Every service-role call, in order, with what it was scoped to. */
  calls: [] as string[],
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: h.getUser } }),
}));

// select("avatar_url").eq().maybeSingle() -> profileRead;
// update(values).eq().select().maybeSingle() -> profileUpdate(values);
// storage.from(bucket).upload / remove.
vi.mock("@/lib/supabase/service-role", () => ({
  createClient: () => ({
    rpc: (name: string, args: Record<string, unknown>) => {
      h.calls.push(`rpc ${name} ${args.p_user_id}`);
      return h.rpc(name, args);
    },
    from: (table: string) => {
      expect(table).toBe("user_profiles");
      return {
        select: (columns: string) => ({
          eq: (column: string, value: unknown) => {
            h.calls.push(`read ${columns} ${column}=${value}`);
            return { maybeSingle: () => h.profileRead() };
          },
        }),
        update: (values: { avatar_url: string | null }) => ({
          eq: (column: string, value: unknown) => {
            h.calls.push(`update avatar_url=${values.avatar_url} ${column}=${value}`);
            return { select: () => ({ maybeSingle: () => h.profileUpdate(values) }) };
          },
        }),
      };
    },
    storage: {
      from: (bucket: string) => {
        expect(bucket).toBe("avatars");
        return {
          upload: (path: string, body: Uint8Array, options: unknown) => {
            h.calls.push(`upload ${path}`);
            return h.upload(path, body, options);
          },
          remove: (paths: string[]) => {
            h.calls.push(`remove ${paths.join(",")}`);
            return h.remove(paths);
          },
        };
      },
    },
  }),
}));

vi.mock("@/lib/profile/moderation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/profile/moderation")>();
  return { ...actual, gatewayCredential: h.credential, moderateImage: h.moderate };
});

import { DELETE, POST } from "./route";
import { avatarPublicBase } from "@/lib/profile/avatar";

const USER = "11111111-1111-1111-1111-111111111111";
const AVATARS = avatarPublicBase("https://proj.supabase.co");
const OLD = `${AVATARS}${USER}/old.webp`;

const WEBP = new Uint8Array([...Buffer.from("RIFF"), 4, 0, 0, 0, ...Buffer.from("WEBPVP8 "), 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function post(body: BodyInit | null, type: string | null = "image/webp", headers: Record<string, string> = {}) {
  return POST(
    new Request("http://localhost/api/profile/avatar", {
      method: "POST",
      body,
      headers: { ...(type ? { "Content-Type": type } : {}), ...headers },
    }),
  );
}

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
  vi.stubEnv("VERCEL_ENV", "production");
  h.calls.length = 0;
  h.getUser.mockReset().mockResolvedValue({ data: { user: { id: USER } } });
  h.rpc.mockReset().mockResolvedValue({ data: "event-1", error: null });
  h.profileRead.mockReset().mockResolvedValue({ data: { avatar_url: OLD }, error: null });
  h.profileUpdate.mockReset().mockImplementation(async (values: object) => ({
    data: { id: USER, is_public: true, ...values },
    error: null,
  }));
  h.upload.mockReset().mockResolvedValue({ error: null });
  h.remove.mockReset().mockResolvedValue({ error: null });
  h.credential.mockReset().mockResolvedValue("gateway-token");
  h.moderate.mockReset().mockResolvedValue({ outcome: "allowed" });
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  warn.mockRestore();
  error.mockRestore();
});

const stored = () => h.calls.filter((c) => c.startsWith("upload") || c.startsWith("update"));

describe("POST /api/profile/avatar", () => {
  it("checks, stores in the caller's folder, points the profile at it, then deletes the old photo", async () => {
    const res = await post(WEBP);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.avatar_url).toMatch(new RegExp(`^${AVATARS}${USER}/[0-9a-f-]{36}\\.webp$`));
    expect(res.headers.get("Cache-Control")).toBe("no-store");

    expect(h.moderate).toHaveBeenCalledWith(WEBP, "image/webp", "gateway-token");
    const path = body.avatar_url.slice(AVATARS.length);
    expect(h.calls).toEqual([
      `rpc reserve_avatar_upload ${USER}`,
      `read avatar_url id=${USER}`,
      `upload ${path}`,
      `update avatar_url=${AVATARS}${path} id=${USER}`,
      `remove ${USER}/old.webp`,
    ]);
    expect(h.rpc).toHaveBeenCalledWith("reserve_avatar_upload", { p_user_id: USER, p_daily_cap: 10 });
    expect(h.upload.mock.calls[0][2]).toMatchObject({ contentType: "image/webp", upsert: false });
  });

  it("stores a JPEG as .jpg", async () => {
    const res = await post(JPEG, "image/jpeg");
    expect(res.status).toBe(200);
    expect((await res.json()).avatar_url).toMatch(/\.jpg$/);
  });

  it("refuses a signed-out visitor before reading anything", async () => {
    h.getUser.mockResolvedValue({ data: { user: null } });
    expect((await post(WEBP)).status).toBe(401);
    expect(h.calls).toEqual([]);
    expect(h.moderate).not.toHaveBeenCalled();
  });

  it("refuses a photo over 1 MB, by its header or by its bytes", async () => {
    const big = new Uint8Array(1024 * 1024 + 1);
    big.set(WEBP);
    expect((await post(big)).status).toBe(413);
    // A body that lies about its length is still cut off at 1 MB.
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(big);
        controller.close();
      },
    });
    const res = await POST(
      new Request("http://localhost/api/profile/avatar", {
        method: "POST",
        body: stream,
        headers: { "Content-Type": "image/webp" },
        // @ts-expect-error Node's fetch needs this for a stream body.
        duplex: "half",
      }),
    );
    expect(res.status).toBe(413);
    expect(h.calls).toEqual([]);
  });

  it("accepts exactly 1 MB", async () => {
    const max = new Uint8Array(1024 * 1024);
    max.set(WEBP);
    expect((await post(max)).status).toBe(200);
  });

  it("refuses a type other than WebP or JPEG, by header", async () => {
    for (const type of ["image/png", "image/gif", "text/plain", null]) {
      expect((await post(WEBP, type)).status).toBe(415);
    }
    expect(h.calls).toEqual([]);
  });

  it("refuses bytes that are not what the header claims (magic bytes, not the header)", async () => {
    expect((await post(PNG, "image/webp")).status).toBe(415);
    expect((await post(PNG, "image/jpeg")).status).toBe(415);
    expect((await post(JPEG, "image/webp")).status).toBe(415);
    expect((await post(WEBP, "image/jpeg")).status).toBe(415);
    expect((await post(new TextEncoder().encode("<svg onload=alert(1)>"), "image/webp")).status).toBe(415);
    // RIFF but not WEBP (a WAV file, say).
    const wav = new Uint8Array([...Buffer.from("RIFF"), 4, 0, 0, 0, ...Buffer.from("WAVEfmt ")]);
    expect((await post(wav, "image/webp")).status).toBe(415);
    expect(h.calls).toEqual([]);
    expect(h.moderate).not.toHaveBeenCalled();
  });

  it("refuses an empty body", async () => {
    expect((await post(new Uint8Array())).status).toBe(400);
  });

  it("refuses a flagged photo, stores nothing, and logs the id and categories without the image", async () => {
    h.moderate.mockResolvedValue({ outcome: "rejected", categories: ["sexual", "violence"] });
    const res = await post(WEBP);
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBe("This photo can't be used. Please choose another.");
    expect(stored()).toEqual([]);
    expect(h.calls.some((c) => c.startsWith("remove"))).toBe(false);
    expect(warn).toHaveBeenCalledWith("Profile photo rejected by moderation:", {
      userId: USER,
      categories: ["sexual", "violence"],
    });
    expect(JSON.stringify([...warn.mock.calls, ...error.mock.calls])).not.toContain("base64");
  });

  it("refuses, storing nothing, when the check errors or times out", async () => {
    h.moderate.mockResolvedValue({ outcome: "error", detail: "timed out" });
    const res = await post(WEBP);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("Couldn't check your photo. Please try again.");
    expect(stored()).toEqual([]);
    expect(error).toHaveBeenCalled();
  });

  it("in production with no Gateway credential: refuses as paused and logs an error, before the cap", async () => {
    h.credential.mockResolvedValue(null);
    const res = await post(WEBP);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/paused/);
    expect(error).toHaveBeenCalled();
    expect(h.calls).toEqual([]);
    expect(h.moderate).not.toHaveBeenCalled();
  });

  it("outside production with no Gateway credential: skips the check with a warning", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    h.credential.mockResolvedValue(null);
    expect((await post(WEBP)).status).toBe(200);
    expect(h.moderate).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/moderation skipped/));

    vi.stubEnv("VERCEL_ENV", "");
    expect((await post(WEBP)).status).toBe(200);
  });

  it("refuses at the daily cap, before the check and with nothing stored", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "avatar_upload_cap_reached" } });
    const res = await post(WEBP);
    expect(res.status).toBe(429);
    expect((await res.json()).error).toMatch(/tomorrow/);
    expect(h.moderate).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);
  });

  it("takes the cap from PER_USER_DAILY_AVATAR_UPLOADS", async () => {
    vi.stubEnv("PER_USER_DAILY_AVATAR_UPLOADS", "3");
    await post(WEBP);
    expect(h.rpc).toHaveBeenCalledWith("reserve_avatar_upload", { p_user_id: USER, p_daily_cap: 3 });
  });

  it("answers 500 without leaking when the cap cannot be read", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "relation does not exist" } });
    const res = await post(WEBP);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("relation");
    expect(h.moderate).not.toHaveBeenCalled();
  });

  it("leaves an external or someone else's old photo alone", async () => {
    for (const avatar_url of ["https://example.com/a.png", `${AVATARS}someone-else/a.webp`, null]) {
      h.calls.length = 0;
      h.profileRead.mockResolvedValueOnce({ data: { avatar_url }, error: null });
      expect((await post(WEBP)).status).toBe(200);
      expect(h.calls.some((c) => c.startsWith("remove"))).toBe(false);
    }
  });

  it("a failed upload changes nothing", async () => {
    h.upload.mockResolvedValue({ error: { message: "storage down" } });
    const res = await post(WEBP);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("storage down");
    expect(h.calls.some((c) => c.startsWith("update"))).toBe(false);
    expect(h.calls.some((c) => c.startsWith("remove"))).toBe(false);
  });

  it("a failed save removes the photo just stored and keeps the old one", async () => {
    h.profileUpdate.mockResolvedValue({ data: null, error: { message: "boom" } });
    const res = await post(WEBP);
    expect(res.status).toBe(500);
    const uploaded = h.calls.find((c) => c.startsWith("upload"))!.slice("upload ".length);
    expect(h.calls.at(-1)).toBe(`remove ${uploaded}`);
    expect(h.calls).not.toContain(`remove ${USER}/old.webp`);
  });

  it("a failed delete of the old photo still counts as changed", async () => {
    h.remove.mockResolvedValue({ error: { message: "nope" } });
    expect((await post(WEBP)).status).toBe(200);
    expect(error).toHaveBeenCalledWith("Could not delete the previous profile photo:", { message: "nope" });
  });
});

describe("DELETE /api/profile/avatar", () => {
  it("clears the caller's photo, then deletes the file", async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect((await res.json()).avatar_url).toBeNull();
    expect(h.calls).toEqual([
      `read avatar_url id=${USER}`,
      `update avatar_url=null id=${USER}`,
      `remove ${USER}/old.webp`,
    ]);
  });

  it("refuses a signed-out visitor", async () => {
    h.getUser.mockResolvedValue({ data: { user: null } });
    expect((await DELETE()).status).toBe(401);
    expect(h.calls).toEqual([]);
  });

  it("clears an external URL without deleting anything", async () => {
    h.profileRead.mockResolvedValue({ data: { avatar_url: "https://example.com/a.png" }, error: null });
    expect((await DELETE()).status).toBe(200);
    expect(h.calls.some((c) => c.startsWith("remove"))).toBe(false);
  });

  it("a failed clear keeps the photo, file and all", async () => {
    h.profileUpdate.mockResolvedValue({ data: null, error: { message: "boom" } });
    const res = await DELETE();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("boom");
    expect(h.calls.some((c) => c.startsWith("remove"))).toBe(false);
  });
});
