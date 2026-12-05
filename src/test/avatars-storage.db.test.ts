/**
 * The avatars bucket (20261121000000_avatars_bucket.sql) and the server-only
 * upload path (20261205000000_avatar_uploads_through_server.sql), against a
 * real local Supabase: Storage enforces the bucket limits and Postgres the
 * RLS on storage.objects, so only a running stack can prove them.
 *
 * Since 20261205000000 a signed-in user holds no storage policy on the bucket:
 * every photo is written by POST /api/profile/avatar with the service role,
 * after the moderation check, so a user's own JWT must not be able to upload,
 * overwrite, delete or list anything, not even in their own folder.
 *
 * Opt-in, since CI has no database: start Supabase, apply the migrations
 * (`supabase migration up --local`, or `supabase db reset`, LOCAL ONLY), then
 *
 *   SUPABASE_DB_TESTS=1 npx vitest run src/test/avatars-storage.db.test.ts
 *
 * Each run makes two throwaway users and deletes them and their objects at
 * the end; the seeded accounts are untouched.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { AVATAR_BUCKET, avatarPath, avatarPublicBase } from "@/lib/profile/avatar";

const enabled = process.env.SUPABASE_DB_TESTS === "1";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

// The smallest valid WebP (a 1×1 lossless image); the bucket checks the
// declared type and size, not the pixels.
const WEBP = Buffer.from(
  "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==",
  "base64",
);
const webp = () => new Blob([WEBP], { type: "image/webp" });

describe.skipIf(!enabled)("avatars bucket against local Supabase", () => {
  const options = { auth: { autoRefreshToken: false, persistSession: false } };
  let service: SupabaseClient;
  let anon: SupabaseClient;
  let alice: { id: string; client: SupabaseClient };
  let bob: { id: string; client: SupabaseClient };

  async function makeUser(label: string) {
    const email = `avatars-${label}-${randomUUID()}@example.com`;
    const password = `pw-${randomUUID()}`;
    const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    const client = createClient(url, anonKey, options);
    const { error: signInError } = await client.auth.signInWithPassword({ email, password });
    if (signInError) throw signInError;
    return { id: data.user.id, client };
  }

  async function exists(path: string) {
    const [folder, name] = path.split("/");
    const { data, error } = await service.storage.from(AVATAR_BUCKET).list(folder, { search: name });
    if (error) throw error;
    return data.some((o) => o.name === name);
  }

  /** A photo in the user's folder, written as the route writes it. */
  async function serverUpload(userId: string) {
    const path = avatarPath(userId, randomUUID());
    const { error } = await service.storage.from(AVATAR_BUCKET).upload(path, WEBP, { contentType: "image/webp" });
    if (error) throw error;
    return path;
  }

  beforeAll(async () => {
    service = createClient(url, serviceKey, options);
    anon = createClient(url, anonKey, options);
    alice = await makeUser("alice");
    bob = await makeUser("bob");
  });

  afterAll(async () => {
    for (const user of [alice, bob]) {
      if (!user) continue;
      const { data } = await service.storage.from(AVATAR_BUCKET).list(user.id);
      if (data?.length) {
        await service.storage.from(AVATAR_BUCKET).remove(data.map((o) => `${user.id}/${o.name}`));
      }
      await service.auth.admin.deleteUser(user.id);
    }
  });

  it("is public, WebP or JPEG, 1 MB", async () => {
    const { data, error } = await service.storage.getBucket(AVATAR_BUCKET);
    expect(error).toBeNull();
    expect(data).toMatchObject({ public: true, file_size_limit: 1048576, allowed_mime_types: ["image/webp", "image/jpeg"] });
  });

  it("the service role writes to a user's folder, and anyone can fetch it by its public URL", async () => {
    const path = await serverUpload(alice.id);
    expect(await exists(path)).toBe(true);

    const { data } = anon.storage.from(AVATAR_BUCKET).getPublicUrl(path);
    expect(data.publicUrl).toBe(`${avatarPublicBase(url)}${path}`);
    const res = await fetch(data.publicUrl);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
  });

  it("a signed-in user cannot upload directly, not even to their own folder", async () => {
    for (const type of ["image/webp", "image/jpeg"] as const) {
      const path = avatarPath(alice.id, randomUUID(), type);
      const { error } = await alice.client.storage
        .from(AVATAR_BUCKET)
        .upload(path, new Blob([WEBP], { type }), { contentType: type });
      expect(error).not.toBeNull();
      expect(await exists(path)).toBe(false);
    }
  });

  it("signed out, cannot upload at all", async () => {
    const path = avatarPath(alice.id, randomUUID());
    const { error } = await anon.storage
      .from(AVATAR_BUCKET)
      .upload(path, webp(), { contentType: "image/webp" });
    expect(error).not.toBeNull();
    expect(await exists(path)).toBe(false);
  });

  it("a signed-in user cannot overwrite or delete their own stored photo", async () => {
    const path = await serverUpload(alice.id);

    const overwrite = await alice.client.storage
      .from(AVATAR_BUCKET)
      .upload(path, webp(), { contentType: "image/webp", upsert: true });
    expect(overwrite.error).not.toBeNull();

    // RLS hides the row, so Storage reports nothing removed rather than an error.
    const { data } = await alice.client.storage.from(AVATAR_BUCKET).remove([path]);
    expect(data ?? []).toEqual([]);
    expect(await exists(path)).toBe(true);
  });

  it("cannot list any folder, their own included, and signed out cannot list at all", async () => {
    await serverUpload(alice.id);
    await serverUpload(bob.id);

    expect((await alice.client.storage.from(AVATAR_BUCKET).list(alice.id)).data ?? []).toEqual([]);
    expect((await alice.client.storage.from(AVATAR_BUCKET).list(bob.id)).data ?? []).toEqual([]);
    expect((await anon.storage.from(AVATAR_BUCKET).list(bob.id)).data ?? []).toEqual([]);
  });

  it("the bucket limits hold for the service role too: no other type, nothing over 1 MB", async () => {
    const png = await service.storage
      .from(AVATAR_BUCKET)
      .upload(`${alice.id}/${randomUUID()}.png`, WEBP, { contentType: "image/png" });
    expect(png.error).not.toBeNull();

    const big = await service.storage
      .from(AVATAR_BUCKET)
      .upload(avatarPath(alice.id, randomUUID()), new Uint8Array(1024 * 1024 + 1), { contentType: "image/webp" });
    expect(big.error).not.toBeNull();
  });

  describe("the daily upload cap (reserve_avatar_upload)", () => {
    it("counts per user and refuses past the cap", async () => {
      for (let i = 0; i < 2; i++) {
        const { error } = await service.rpc("reserve_avatar_upload", { p_user_id: bob.id, p_daily_cap: 2 });
        expect(error).toBeNull();
      }
      const third = await service.rpc("reserve_avatar_upload", { p_user_id: bob.id, p_daily_cap: 2 });
      expect(third.error?.message).toBe("avatar_upload_cap_reached");

      // Another user's count is their own.
      const other = await service.rpc("reserve_avatar_upload", { p_user_id: alice.id, p_daily_cap: 2 });
      expect(other.error).toBeNull();
    });

    it("signed-in users and visitors can neither call it nor read the ledger", async () => {
      for (const client of [alice.client, anon]) {
        const call = await client.rpc("reserve_avatar_upload", { p_user_id: alice.id, p_daily_cap: 100 });
        expect(call.error).not.toBeNull();
        const read = await client.from("avatar_upload_events").select("id");
        expect(read.error).not.toBeNull();
      }
    });
  });
});
