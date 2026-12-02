/**
 * The per-user daily cover cap (20261202000000_cover_daily_cap.sql) against a
 * real local Supabase: reserve_cover_generation counts the owner's
 * cover_generation_events over a rolling 24 hours across meditations, and
 * release gives the slot back.
 *
 * Opt-in, since CI has no database: start Supabase, apply the migrations
 * (`supabase migration up --local`, LOCAL ONLY), then
 *
 *   SUPABASE_DB_TESTS=1 npx vitest run src/test/cover-daily-cap.db.test.ts
 *
 * Each run makes one throwaway user and deletes it (and so its meditations
 * and ledger rows) at the end.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const enabled = process.env.SUPABASE_DB_TESTS === "1";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

describe.skipIf(!enabled)("per-user daily cover cap against local Supabase", () => {
  const options = { auth: { autoRefreshToken: false, persistSession: false } };
  let service: SupabaseClient;
  let owner: SupabaseClient;
  let ownerId: string;

  const newMeditation = async () => {
    const { data, error } = await owner
      .from("meditations")
      .insert({ user_id: ownerId, title: "Daily cap", script: "Breathe.", status: "script_ready", is_public: false, settings: {} })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  };
  const reserve = (client: SupabaseClient, meditation: string, cap?: number) =>
    client.rpc("reserve_cover_generation", {
      p_meditation: meditation,
      ...(cap === undefined ? {} : { p_daily_cap: cap }),
    });
  const release = (client: SupabaseClient, meditation: string) =>
    client.rpc("release_cover_generation", { p_meditation: meditation });
  const ledger = async () => {
    const { count, error } = await service
      .from("cover_generation_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", ownerId);
    if (error) throw error;
    return count ?? 0;
  };
  const generations = async (meditation: string) => {
    const { data, error } = await service.from("meditations").select("cover_generations").eq("id", meditation).single();
    if (error) throw error;
    return data.cover_generations as number;
  };

  beforeAll(async () => {
    service = createClient(url, serviceKey, options);
    const email = `cover-daily-${randomUUID()}@example.com`;
    const password = `pw-${randomUUID()}`;
    const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    ownerId = data.user.id;
    owner = createClient(url, anonKey, options);
    const { error: signInError } = await owner.auth.signInWithPassword({ email, password });
    if (signInError) throw signInError;
  });

  afterAll(async () => {
    if (ownerId) await service.auth.admin.deleteUser(ownerId);
  });

  beforeEach(async () => {
    const { error } = await service.from("cover_generation_events").delete().eq("user_id", ownerId);
    if (error) throw error;
  });

  it("counts the owner's covers across meditations and refuses at the daily cap", async () => {
    // 3 + 1 across two meditations reaches a cap of 4.
    const first = await newMeditation();
    const second = await newMeditation();
    for (const expected of [1, 2, 3]) expect((await reserve(service, first, 4)).data).toBe(expected);
    expect((await reserve(service, second, 4)).data).toBe(1);
    expect(await ledger()).toBe(4);

    const third = await newMeditation();
    const refused = await reserve(service, third, 4);
    expect(refused.data).toBeNull();
    expect(refused.error?.message).toBe("daily_cover_cap_reached");
    // Refused before anything was spent.
    expect(await generations(third)).toBe(0);
    expect(await ledger()).toBe(4);
  });

  it("defaults the daily cap to 10 when the caller passes none", async () => {
    for (let i = 0; i < 3; i++) {
      const meditation = await newMeditation();
      for (const expected of [1, 2, 3]) expect((await reserve(service, meditation)).data).toBe(expected);
    }
    const tenth = await newMeditation();
    expect((await reserve(service, tenth)).data).toBe(1);
    const refused = await reserve(service, tenth);
    expect(refused.error?.message).toBe("daily_cover_cap_reached");
    expect(await ledger()).toBe(10);
  });

  it("gives the daily slot back on release", async () => {
    const meditation = await newMeditation();
    expect((await reserve(service, meditation, 1)).data).toBe(1);
    expect((await reserve(service, meditation, 1)).error?.message).toBe("daily_cover_cap_reached");

    expect((await release(service, meditation)).error).toBeNull();
    expect(await ledger()).toBe(0);
    expect(await generations(meditation)).toBe(0);
    expect((await reserve(service, meditation, 1)).data).toBe(1);
  });

  it("forgets covers older than 24 hours", async () => {
    const meditation = await newMeditation();
    expect((await reserve(service, meditation, 1)).data).toBe(1);
    // Age the row past the window: the ledger has no update grant, so replace it.
    await service.from("cover_generation_events").delete().eq("user_id", ownerId);
    const { error } = await service.from("cover_generation_events").insert({
      user_id: ownerId,
      meditation_id: meditation,
      created_at: new Date(Date.now() - 25 * 3600 * 1000).toISOString(),
    });
    if (error) throw error;
    expect((await reserve(service, meditation, 1)).data).toBe(2);
  });

  it("holds the daily cap under concurrent calls across meditations", async () => {
    const meditations = await Promise.all(Array.from({ length: 6 }, () => newMeditation()));
    const results = await Promise.all(meditations.map((m) => reserve(service, m, 4)));
    expect(results.filter((r) => r.data === 1)).toHaveLength(4);
    expect(results.filter((r) => r.error?.message === "daily_cover_cap_reached")).toHaveLength(2);
    expect(await ledger()).toBe(4);
  });

  it("keeps the ledger row when the meditation is deleted, so deleting refunds nothing", async () => {
    const meditation = await newMeditation();
    expect((await reserve(service, meditation, 1)).data).toBe(1);
    const { error } = await service.from("meditations").delete().eq("id", meditation);
    if (error) throw error;
    expect(await ledger()).toBe(1);
    const next = await newMeditation();
    expect((await reserve(service, next, 1)).error?.message).toBe("daily_cover_cap_reached");
  });

  it("is the service role's alone: the owner and anon can neither call it nor read the ledger", async () => {
    const meditation = await newMeditation();
    const anon = createClient(url, anonKey, options);
    for (const client of [owner, anon]) {
      expect((await reserve(client, meditation, 100)).error?.code).toBe("42501");
      const { error } = await client.from("cover_generation_events").select("id").limit(1);
      expect(error?.code).toBe("42501");
    }
    expect(await ledger()).toBe(0);
  });
});
