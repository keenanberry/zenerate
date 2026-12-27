/**
 * Discover's duration filter against rows whose settings an owner wrote by
 * hand (ZEN-49), on a real local Supabase. Opt-in, since CI has no database:
 * with the migrations applied,
 *
 *   SUPABASE_DB_TESTS=1 npx vitest run src/test/discover-duration.db.test.ts
 *
 * Each run makes a throwaway user and deletes it at the end.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const enabled = process.env.SUPABASE_DB_TESTS === "1";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const CHECK_VIOLATION = "23514";

describe.skipIf(!enabled)("meditation durations against local Supabase", () => {
  let service: SupabaseClient;
  let owner: SupabaseClient;
  let anon: SupabaseClient;
  let userId: string;
  let id: string;

  beforeAll(async () => {
    const options = { auth: { autoRefreshToken: false, persistSession: false } };
    service = createClient(url, serviceKey, options);
    anon = createClient(url, anonKey, options);
    owner = createClient(url, anonKey, options);
    const email = `duration-${randomUUID()}@example.com`;
    const password = `pw-${randomUUID()}`;
    const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (error) throw error;
    userId = data.user.id;
    const { error: signInError } = await owner.auth.signInWithPassword({ email, password });
    if (signInError) throw signInError;
    const { data: row, error: insertError } = await service
      .from("meditations")
      .insert({ user_id: userId, title: "Duration", script: "Breathe.", status: "completed", audio_path: `${userId}/x/y.mp3`, is_public: true, settings: { duration: 9 } })
      .select("id")
      .single();
    if (insertError) throw insertError;
    id = row.id;
  });

  afterAll(async () => {
    if (userId) await service.auth.admin.deleteUser(userId);
  });

  const setDuration = (duration: unknown) =>
    owner.from("meditations").update({ settings: { duration } }).eq("id", id).select("id");

  it.each([99999999999, "99999999999", -5, "soon", { a: 1 }])(
    "refuses the owner's duration %j, and Discover's filter still works",
    async (duration) => {
      const { error } = await setDuration(duration);
      const { error: filterError } = await anon.rpc("discover_meditations", { min_minutes: 5 });
      expect(filterError).toBeNull();
      expect(error?.code).toBe(CHECK_VIOLATION);
    },
  );

  it.each([1, 90, "10", 7.5, null])("takes duration %j", async (duration) => {
    const { data, error } = await setDuration(duration);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
  });

  it("finds a meditation by its length", async () => {
    await setDuration(9);
    const found = async (min: number, max: number) => {
      const { data } = await anon.rpc("discover_meditations", { min_minutes: min, max_minutes: max, row_limit: 100 });
      return (data as { id: string }[]).some((m) => m.id === id);
    };
    expect(await found(9, 9)).toBe(true);
    expect(await found(10, 20)).toBe(false);
  });
});
