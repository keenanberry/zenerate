import { describe, it, expect, vi } from "vitest";
import { getBylines, getMeditationAuthors, MAX_AUTHOR_LOOKUP } from "./authors";

function client(rows: unknown[] = [], error: unknown = null) {
  return { rpc: vi.fn().mockResolvedValue({ data: rows, error }) };
}

describe("getMeditationAuthors", () => {
  it("keys each public author by meditation id", async () => {
    const supabase = client([
      { meditation_id: "m1", author_id: "u1", display_name: "Ada", avatar_url: null },
    ]);
    const authors = await getMeditationAuthors(supabase as never, ["m1", "m2"]);

    expect(supabase.rpc).toHaveBeenCalledWith("meditation_authors", { p_meditation_ids: ["m1", "m2"] });
    expect(authors.get("m1")).toEqual({ id: "u1", display_name: "Ada", avatar_url: null });
    expect(authors.has("m2")).toBe(false);
  });

  it("makes no call for no ids, and dedupes and batches the rest", async () => {
    const supabase = client();
    await getMeditationAuthors(supabase as never, []);
    expect(supabase.rpc).not.toHaveBeenCalled();

    const ids = Array.from({ length: MAX_AUTHOR_LOOKUP + 1 }, (_, i) => `m${i}`);
    await getMeditationAuthors(supabase as never, [...ids, "m0"]);
    expect(supabase.rpc).toHaveBeenCalledTimes(2);
    expect(supabase.rpc.mock.calls[1][1]).toEqual({ p_meditation_ids: [`m${MAX_AUTHOR_LOOKUP}`] });
  });

  it("throws when the lookup fails", async () => {
    await expect(getMeditationAuthors(client([], { message: "boom" }) as never, ["m1"])).rejects.toThrow("boom");
  });
});

describe("getBylines", () => {
  const rows = [
    { meditation_id: "m1", author_id: "u1", display_name: "Ada", avatar_url: null },
    { meditation_id: "m2", author_id: "u2", display_name: "Grace", avatar_url: null },
    { meditation_id: "m3", author_id: "u3", display_name: "  ", avatar_url: null },
    { meditation_id: "m4", author_id: "u4", display_name: null, avatar_url: null },
  ];

  it("names each public author in one call; a meditation with no public author has none", async () => {
    const supabase = client(rows);
    const bylines = await getBylines(supabase as never, ["m1", "m2", "m3", "m4", "m5"], null);

    expect(supabase.rpc).toHaveBeenCalledTimes(1);
    expect(bylines).toEqual({ m1: "Ada", m2: "Grace" });
  });

  it("leaves out the viewer's own meditations", async () => {
    const bylines = await getBylines(client(rows) as never, ["m1", "m2"], "u2");
    expect(bylines).toEqual({ m1: "Ada" });
  });

  it("makes no call for no ids", async () => {
    const supabase = client(rows);
    expect(await getBylines(supabase as never, [], null)).toEqual({});
    expect(supabase.rpc).not.toHaveBeenCalled();
  });

  it("reads a failed lookup as no bylines", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getBylines(client([], { message: "boom" }) as never, ["m1"], null)).toEqual({});
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
