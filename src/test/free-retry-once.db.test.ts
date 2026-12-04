/**
 * One free retry per original failure (20261203000000_free_retry_once.sql)
 * against a real local Supabase: reserve_audio_generation grants a free retry
 * of a failed paid render, once, and refuses a free retry of a failed free
 * retry with 'free_retry_used'. A free retry refunded at start doesn't use it
 * up. isFreeRetryAvailable, which the cards read, gives the same answer.
 *
 * Opt-in, since CI has no database: start Supabase, apply the migrations
 * (`supabase migration up --local`, LOCAL ONLY), then
 *
 *   SUPABASE_DB_TESTS=1 npx vitest run src/test/free-retry-once.db.test.ts
 *
 * Each run makes one throwaway user and deletes it (and so its meditations
 * and ledger rows) at the end.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { isFreeRetryAvailable } from "@/lib/audio/quota";

const enabled = process.env.SUPABASE_DB_TESTS === "1";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

describe.skipIf(!enabled)("one free audio retry per original failure against local Supabase", () => {
  const options = { auth: { autoRefreshToken: false, persistSession: false } };
  let service: SupabaseClient;
  let userId: string;

  const newMeditation = async () => {
    const { data, error } = await service
      .from("meditations")
      .insert({ user_id: userId, title: "Free retry once", script: "Breathe.", status: "script_ready", settings: {} })
      .select("id")
      .single();
    if (error) throw error;
    return data.id as string;
  };
  const reserve = (meditation: string, retryOf: string | null) =>
    service.rpc("reserve_audio_generation", {
      p_user_id: userId,
      p_meditation_id: meditation,
      p_per_user_cap: 1000,
      p_global_cap: 1000000,
      p_retry_of: retryOf,
    });
  const setStatus = async (eventId: string, status: "failed" | "refunded") => {
    const { error } = await service.from("audio_generation_events").update({ status }).eq("id", eventId);
    if (error) throw error;
  };
  const fail = (eventId: string) => setStatus(eventId, "failed");
  // What the generate route does when the workflow won't start.
  const refund = (eventId: string) => setStatus(eventId, "refunded");
  const events = async (meditation: string) => {
    const { data, error } = await service
      .from("audio_generation_events")
      .select("id, is_free_retry, retry_of")
      .eq("meditation_id", meditation)
      .order("created_at", { ascending: true });
    if (error) throw error;
    return data;
  };

  beforeAll(async () => {
    service = createClient(url, serviceKey, options);
    const { data, error } = await service.auth.admin.createUser({
      email: `free-retry-${randomUUID()}@example.com`,
      password: `pw-${randomUUID()}`,
      email_confirm: true,
    });
    if (error) throw error;
    userId = data.user.id;
  });

  afterAll(async () => {
    if (userId) await service.auth.admin.deleteUser(userId);
  });

  it("grants a free retry of a failed paid render, and refuses a free retry of that failed free retry", async () => {
    const meditation = await newMeditation();

    const paid = await reserve(meditation, null);
    expect(paid.error).toBeNull();
    await fail(paid.data);
    expect(await isFreeRetryAvailable(meditation, userId, service)).toEqual({
      available: true,
      eventId: paid.data,
    });

    const free = await reserve(meditation, paid.data);
    expect(free.error).toBeNull();
    await fail(free.data);

    // The failed free retry earns nothing more, here or in the card.
    expect(await isFreeRetryAvailable(meditation, userId, service)).toEqual({
      available: false,
      eventId: null,
    });
    const second = await reserve(meditation, free.data);
    expect(second.data).toBeNull();
    expect(second.error?.message).toBe("free_retry_used");

    // A paid render is still open, and its own failure earns one free retry.
    const paidAgain = await reserve(meditation, null);
    expect(paidAgain.error).toBeNull();
    await fail(paidAgain.data);
    expect((await isFreeRetryAvailable(meditation, userId, service)).eventId).toBe(paidAgain.data);

    expect(await events(meditation)).toEqual([
      { id: paid.data, is_free_retry: false, retry_of: null },
      { id: free.data, is_free_retry: true, retry_of: paid.data },
      { id: paidAgain.data, is_free_retry: false, retry_of: null },
    ]);
  });

  it("leaves the free retry available when it was refunded at start, and ends the chain when the next one fails", async () => {
    const meditation = await newMeditation();
    const paid = await reserve(meditation, null);
    await fail(paid.data);

    // The free retry's workflow would not start: the route refunds it.
    const refunded = await reserve(meditation, paid.data);
    expect(refunded.error).toBeNull();
    await refund(refunded.data);

    // It never ran, so the free retry is still there, here and in the card.
    expect(await isFreeRetryAvailable(meditation, userId, service)).toEqual({
      available: true,
      eventId: paid.data,
    });
    const free = await reserve(meditation, paid.data);
    expect(free.error).toBeNull();

    // This one runs and fails: no more free retries, of either event.
    await fail(free.data);
    expect(await isFreeRetryAvailable(meditation, userId, service)).toEqual({
      available: false,
      eventId: null,
    });
    expect((await reserve(meditation, paid.data)).error?.message).toBe("invalid_retry");
    expect((await reserve(meditation, free.data)).error?.message).toBe("free_retry_used");

    expect((await events(meditation)).filter((e) => e.is_free_retry)).toHaveLength(2);
  });

  it("grants exactly one free retry per paid failure, even when the retry has not failed", async () => {
    const meditation = await newMeditation();
    const paid = await reserve(meditation, null);
    await fail(paid.data);

    const first = await reserve(meditation, paid.data);
    expect(first.error).toBeNull();
    const again = await reserve(meditation, paid.data);
    expect(again.data).toBeNull();
    expect(again.error?.message).toBe("invalid_retry");

    const free = (await events(meditation)).filter((e) => e.is_free_retry);
    expect(free).toHaveLength(1);
  });
});
