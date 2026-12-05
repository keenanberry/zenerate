import { describe, expect, it, vi } from "vitest";
import { changeAvatar, deleteAvatar, removeAvatar, uploadAvatar, type AvatarDeps } from "./avatar-flow";
import type { Profile } from "./profile";
import { OFFLINE } from "./form";
import { AvatarError } from "./resize-avatar";

const PROFILE = { id: "u1", avatar_url: "https://x/new.webp", is_public: false } as Profile;

function setup(overrides: Partial<AvatarDeps> = {}) {
  const deps: AvatarDeps = {
    upload: vi.fn(async () => ({ ok: true as const, profile: PROFILE })),
    remove: vi.fn(async () => ({ ok: true as const, profile: { ...PROFILE, avatar_url: null } })),
    resize: vi.fn(async () => new Blob(["x"], { type: "image/webp" })),
    ...overrides,
  };
  return deps;
}

const file = new File(["x"], "me.jpg", { type: "image/jpeg" });

describe("changeAvatar", () => {
  it("resizes, then hands the prepared photo to the server", async () => {
    const deps = setup();
    expect(await changeAvatar(file, deps)).toEqual({ ok: true, profile: PROFILE });
    const sent = vi.mocked(deps.upload).mock.calls[0][0];
    expect(sent.type).toBe("image/webp");
  });

  it("shows the image step's own message, and sends nothing", async () => {
    const deps = setup({
      resize: async () => {
        throw new AvatarError("Couldn't read that photo. Try a JPEG or PNG.");
      },
    });
    expect(await changeAvatar(file, deps)).toEqual({
      ok: false,
      error: "Couldn't read that photo. Try a JPEG or PNG.",
    });
    expect(deps.upload).not.toHaveBeenCalled();
  });

  it("refuses an encode that is neither WebP nor JPEG", async () => {
    const deps = setup({ resize: async () => new Blob(["x"], { type: "image/png" }) });
    expect(await changeAvatar(file, deps)).toMatchObject({ ok: false });
    expect(deps.upload).not.toHaveBeenCalled();
  });

  it("an unexpected throw is a message, not a crash", async () => {
    const deps = setup({
      resize: async () => {
        throw new Error("canvas exploded");
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await changeAvatar(file, deps)).toEqual({ ok: false, error: "Couldn't prepare that photo. Try another." });
  });

  it("passes the server's refusal through as it is", async () => {
    const refusal = { ok: false as const, error: "This photo can't be used. Please choose another." };
    const deps = setup({ upload: async () => refusal });
    expect(await changeAvatar(file, deps)).toEqual(refusal);
  });
});

describe("removeAvatar", () => {
  it("asks the server to clear and delete the photo", async () => {
    const deps = setup();
    expect(await removeAvatar(deps)).toMatchObject({ ok: true, profile: { avatar_url: null } });
    expect(deps.remove).toHaveBeenCalledOnce();
  });
});

describe("uploadAvatar and deleteAvatar", () => {
  const respond = (status: number, body: unknown) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("POSTs the photo as the raw body, typed by its own type", async () => {
    const fetchImpl = respond(200, PROFILE);
    const photo = new Blob(["x"], { type: "image/jpeg" });
    expect(await uploadAvatar(photo, fetchImpl)).toEqual({ ok: true, profile: PROFILE });
    const [url, init] = vi.mocked(fetchImpl).mock.calls[0];
    expect(url).toBe("/api/profile/avatar");
    expect(init).toMatchObject({ method: "POST", headers: { "Content-Type": "image/jpeg" }, body: photo });
  });

  it("shows the route's sentence on a refusal", async () => {
    const fetchImpl = respond(422, { error: "This photo can't be used. Please choose another." });
    expect(await uploadAvatar(new Blob(["x"], { type: "image/webp" }), fetchImpl)).toEqual({
      ok: false,
      error: "This photo can't be used. Please choose another.",
    });
  });

  it("a refusal with no readable sentence, or a 200 that is not a profile, gets a plain one", async () => {
    const html = vi.fn(async () => new Response("<html>", { status: 502 })) as unknown as typeof fetch;
    expect(await uploadAvatar(new Blob(["x"], { type: "image/webp" }), html)).toEqual({
      ok: false,
      error: "Couldn't save that photo. Try again in a moment.",
    });
    expect(await deleteAvatar(respond(200, { nope: true }))).toEqual({
      ok: false,
      error: "Couldn't remove the photo. Try again in a moment.",
    });
  });

  it("DELETEs to remove, and a network failure says to check the connection", async () => {
    const fetchImpl = respond(200, { ...PROFILE, avatar_url: null });
    expect(await deleteAvatar(fetchImpl)).toMatchObject({ ok: true });
    expect(vi.mocked(fetchImpl).mock.calls[0][1]).toMatchObject({ method: "DELETE" });

    const offline = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await deleteAvatar(offline)).toEqual({ ok: false, error: OFFLINE });
  });
});
