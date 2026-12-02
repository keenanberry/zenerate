import { describe, it, expect, vi, beforeEach } from "vitest";

const { state, tablesRead } = vi.hoisted(() => ({
  state: { user: null as { id: string } | null, favorited: true, bookmarked: true },
  tablesRead: [] as string[],
}));

const ROW = {
  id: "dddd0021-0000-0000-0000-000000000021",
  user_id: "owner-1",
  prompt: "the owner's request",
  status: "completed",
  is_public: true,
  audio_path: "owner-1/dddd0021-0000-0000-0000-000000000021/a.mp3",
};

// A read resolves a tick later, so the favorite and the bookmark land after
// the audio has been signed: getMeditation must not lose them to the copy.
const later = <T>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 5));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => {
      tablesRead.push(table);
      const chain = {
        select: () => chain,
        eq: () => chain,
        single: async () => ({ data: { ...ROW }, error: null }),
        maybeSingle: () => later({ data: state.favorited ? { id: "fav-1" } : null }),
      };
      return chain;
    },
  }),
}));
vi.mock("./bookmarks", () => ({
  getBookmarkedIds: () => later(new Set(state.bookmarked ? [ROW.id] : [])),
}));
// Copies the row at once, as the real one does once it has signed the path.
vi.mock("@/lib/audio/signed-url", () => ({
  hydrateAudioUrl: async (row: object) => ({ ...row, audio_url: "signed", waveform: null }),
  hydrateAudioUrls: async (rows: object[]) => rows,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

import { getMeditation } from "./actions";

beforeEach(() => {
  tablesRead.length = 0;
  state.user = { id: "listener-1" };
  state.favorited = true;
  state.bookmarked = true;
});

describe("getMeditation", () => {
  it("keeps the listener's favorite and bookmark on the signed row", async () => {
    const meditation = await getMeditation(ROW.id);
    expect(meditation.audio_url).toBe("signed");
    expect(meditation.is_favorited).toBe(true);
    expect(meditation.is_bookmarked).toBe(true);
    // Not the owner: the request stays off the page.
    expect(meditation.prompt).toBeNull();
  });

  it("says so when the listener has neither", async () => {
    state.favorited = false;
    state.bookmarked = false;
    const meditation = await getMeditation(ROW.id);
    expect(meditation.is_favorited).toBe(false);
    expect(meditation.is_bookmarked).toBe(false);
  });

  it("keeps the owner's request for the owner", async () => {
    state.user = { id: ROW.user_id };
    expect((await getMeditation(ROW.id)).prompt).toBe(ROW.prompt);
  });

  it("reads no favorite for a signed-out visitor", async () => {
    state.user = null;
    const meditation = await getMeditation(ROW.id);
    expect(tablesRead).toEqual(["meditations"]);
    expect(meditation).not.toHaveProperty("is_favorited");
    expect(meditation).not.toHaveProperty("is_bookmarked");
    expect(meditation.prompt).toBeNull();
  });
});
