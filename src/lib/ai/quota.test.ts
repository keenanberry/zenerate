import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  getDailyChatMessageLimit,
  getGlobalDailyChatTurnLimit,
  MAX_MESSAGE_CHARS,
  reserveChatTurn,
} from "./quota";

describe("getDailyChatMessageLimit", () => {
  const original = { ...process.env };

  beforeEach(() => {
    delete process.env.PER_USER_DAILY_CHAT_MESSAGES;
  });

  afterEach(() => {
    process.env = { ...original };
  });

  it("defaults to 30", () => {
    expect(getDailyChatMessageLimit()).toBe(30);
  });

  it("reads a positive integer env var", () => {
    process.env.PER_USER_DAILY_CHAT_MESSAGES = "5";
    expect(getDailyChatMessageLimit()).toBe(5);
  });

  it("throws on a non-numeric env var", () => {
    process.env.PER_USER_DAILY_CHAT_MESSAGES = "lots";
    expect(() => getDailyChatMessageLimit()).toThrow(/PER_USER_DAILY_CHAT_MESSAGES/);
  });
});

describe("getGlobalDailyChatTurnLimit", () => {
  const original = { ...process.env };

  beforeEach(() => {
    delete process.env.MAX_GLOBAL_DAILY_CHAT_TURNS;
  });

  afterEach(() => {
    process.env = { ...original };
  });

  it("defaults to 100, within the monthly spend limit at the worst case", () => {
    expect(getGlobalDailyChatTurnLimit()).toBe(100);
  });

  it("reads a positive integer env var", () => {
    process.env.MAX_GLOBAL_DAILY_CHAT_TURNS = "50";
    expect(getGlobalDailyChatTurnLimit()).toBe(50);
  });
});

describe("reserveChatTurn", () => {
  const original = { ...process.env };

  afterEach(() => {
    process.env = { ...original };
  });

  function rpcReturning(result: { data: unknown; error: { message: string } | null }) {
    return { rpc: vi.fn(() => Promise.resolve(result)) };
  }

  function ledgerReturning(result: { data: unknown; error: { message: string } | null }) {
    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      order: vi.fn(() => query),
      range: vi.fn(() => query),
      maybeSingle: vi.fn(() => Promise.resolve(result)),
    };
    return { from: vi.fn(() => query), query };
  }

  it("reserves through reserve_chat_turn with both daily caps", async () => {
    process.env.PER_USER_DAILY_CHAT_MESSAGES = "7";
    process.env.MAX_GLOBAL_DAILY_CHAT_TURNS = "70";
    const supabase = rpcReturning({ data: "turn-1", error: null });

    expect(await reserveChatTurn(supabase as never, "user-1")).toEqual({ ok: true });
    expect(supabase.rpc).toHaveBeenCalledWith("reserve_chat_turn", {
      p_user_id: "user-1",
      p_per_user_cap: 7,
      p_global_cap: 70,
    });
  });

  it("maps global_cap_reached to a refusal", async () => {
    const supabase = rpcReturning({ data: null, error: { message: "global_cap_reached" } });
    expect(await reserveChatTurn(supabase as never, "user-1")).toEqual({
      ok: false,
      reason: "global_cap_reached",
    });
  });

  it("maps quota_exceeded to a refusal that says when the next turn frees up", async () => {
    process.env.PER_USER_DAILY_CHAT_MESSAGES = "3";
    const ledger = ledgerReturning({ data: { created_at: "2026-12-03T09:15:00.000Z" }, error: null });
    const supabase = { ...rpcReturning({ data: null, error: { message: "quota_exceeded" } }), ...ledger };

    expect(await reserveChatTurn(supabase as never, "user-1")).toEqual({
      ok: false,
      reason: "quota_exceeded",
      resetsAt: "2026-12-04T09:15:00.000Z",
    });
    // The third-newest turn is the one that leaves the window first.
    expect(ledger.query.range).toHaveBeenCalledWith(2, 2);
    expect(ledger.query.eq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("still refuses at the ceiling when the ledger cannot be read", async () => {
    const ledger = ledgerReturning({ data: null, error: { message: "boom" } });
    const supabase = { ...rpcReturning({ data: null, error: { message: "quota_exceeded" } }), ...ledger };
    expect(await reserveChatTurn(supabase as never, "user-1")).toEqual({
      ok: false,
      reason: "quota_exceeded",
      resetsAt: null,
    });
  });

  it("rethrows any other error", async () => {
    const supabase = rpcReturning({ data: null, error: { message: "boom" } });
    await expect(reserveChatTurn(supabase as never, "user-1")).rejects.toThrow(/boom/);
  });
});

describe("MAX_MESSAGE_CHARS", () => {
  it("is a sane positive cap", () => {
    expect(MAX_MESSAGE_CHARS).toBeGreaterThan(500);
    expect(MAX_MESSAGE_CHARS).toBeLessThan(20000);
  });
});
