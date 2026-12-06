import { beforeEach, describe, expect, it, vi } from "vitest";

// The page's reads and parts reduced to markers, to see what reaches the
// header's meta line.
let user: { id: string } | null;
let meditation: Record<string, unknown>;

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/lib/profile/viewer", () => ({ getSessionUser: async () => user }));
vi.mock("@/lib/meditation/actions", () => ({ getMeditation: async () => meditation }));
vi.mock("@/lib/audio/quota", () => ({
  getQuotaUsage: async () => ({ used: 0, limit: 0, remaining: 0, resetsAt: "" }),
  isFreeRetryAvailable: async () => ({ available: false, eventId: null }),
}));
vi.mock("@/lib/chat/actions", () => ({ getMeditationChatId: async () => null }));
vi.mock("@/lib/meditation/ratings", () => ({
  getRatingStats: async () => new Map(),
  getOwnRating: async () => ({ ok: true, value: null }),
  hasListened: async () => false,
}));
vi.mock("@/lib/seo/metadata", () => ({ meditationMetadata: () => ({}), siteUrl: new URL("https://example.com/") }));
vi.mock("@/lib/meditation/report", () => ({ reportHref: () => "mailto:x" }));
const getBylines = vi.fn<(...args: unknown[]) => Promise<Record<string, string>>>(async () => ({}));
vi.mock("@/lib/profile/authors", () => ({ getBylines: (...args: unknown[]) => getBylines(...args) }));

const Stub = () => null;
vi.mock("@/components/audio-section", () => ({ AudioSection: Stub }));
vi.mock("@/components/script-playback", () => ({ ScriptPlaybackProvider: Stub }));
vi.mock("@/components/meditation-page", () => ({ MeditationPageProvider: Stub, ScriptDisclosure: Stub }));
vi.mock("@/components/back-origin", () => ({ MeditationParentLink: Stub }));
vi.mock("@/components/meditation-cover", () => ({ MeditationCover: Stub }));
vi.mock("@/components/meditation-details", () => ({ MeditationDetails: () => null }));
vi.mock("@/components/meditation-versions", () => ({ MeditationVersions: Stub, preloadMeditationVersions: () => {} }));
vi.mock("@/components/meditation-ratings", () => ({ MeditationRatings: Stub }));

const { default: MeditationDetailPage } = await import("./page");
const { MeditationDetails } = await import("@/components/meditation-details");

type Element = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as Element;
  return [el, ...elements(el.props.children)];
}

/** The byline the page hands the header, if any. */
async function byline() {
  const tree = await MeditationDetailPage({ params: Promise.resolve({ id: "m1" }) });
  return elements(tree).find((el) => el.type === MeditationDetails)?.props.byline;
}

describe("MeditationDetailPage byline", () => {
  beforeEach(() => {
    user = null;
    meditation = { id: "m1", user_id: "u1", title: "Rain", is_public: true, status: "completed", tags: [] };
    getBylines.mockReset().mockResolvedValue({ m1: "Ada" });
  });

  it("signed out: names the public author", async () => {
    // Signed out, the row carries no user_id (anon cannot read it).
    meditation.user_id = undefined;
    expect(await byline()).toBe("Ada");
    expect(getBylines.mock.calls[0].slice(1)).toEqual([["m1"], undefined]);
  });

  it("signed in, someone else's: names the author, passing the viewer", async () => {
    user = { id: "u2" };
    expect(await byline()).toBe("Ada");
    expect(getBylines.mock.calls[0][2]).toBe("u2");
  });

  it("no public author: no byline", async () => {
    getBylines.mockResolvedValue({});
    expect(await byline()).toBeUndefined();
  });

  it("the viewer's own: no byline, and no lookup", async () => {
    user = { id: "u1" };
    expect(await byline()).toBeUndefined();
    expect(getBylines).not.toHaveBeenCalled();
  });

  it("a private meditation: no lookup", async () => {
    user = { id: "u2" };
    meditation.is_public = false;
    expect(await byline()).toBeUndefined();
    expect(getBylines).not.toHaveBeenCalled();
  });
});
