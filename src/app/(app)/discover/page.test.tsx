import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The page's own header, with its data and client parts reduced to markers.
let viewer: { user: { id: string; email: string } | null; displayName: string | null; avatarUrl: string | null };

vi.mock("@/lib/profile/viewer", () => ({ getViewer: async () => viewer }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: viewer.user } }) } }),
}));
let popular: { id: string }[] = [];
let picked: { id: string }[] = [];
let found: { id: string }[] = [];
vi.mock("@/lib/meditation/actions", () => ({
  getPickedForYou: async () => picked,
  getPopularMeditations: async () => popular,
  getPublicMeditations: async () => found,
}));
const getBylines = vi.fn<(...args: unknown[]) => Promise<Record<string, string>>>(async () => ({}));
vi.mock("@/lib/profile/authors", () => ({ getBylines: (...args: unknown[]) => getBylines(...args) }));
vi.mock("@/lib/meditation/ratings", () => ({ withRatingStats: async (_: unknown, lists: unknown[]) => lists }));
vi.mock("@/components/account-avatar-link", () => ({
  AccountAvatarLink: (props: { initials: string; avatarUrl?: string | null; className?: string }) => (
    <a data-avatar={props.initials} data-avatar-url={props.avatarUrl ?? ""} className={props.className} />
  ),
}));
vi.mock("./search", () => ({ DiscoverSearch: () => <form /> }));
vi.mock("./category-grid", () => ({ CategoryGrid: () => <div /> }));
vi.mock("./discover-row", () => ({ DiscoverRow: () => <section /> }));
vi.mock("./view-wrapper", () => ({ DiscoverViewWrapper: () => <div /> }));
vi.mock("@/components/meditation-list-view", () => ({ MeditationListView: () => <ul /> }));

const { default: DiscoverPage } = await import("./page");
const { DiscoverRow } = await import("./discover-row");
const { MeditationListView } = await import("@/components/meditation-list-view");

type Element = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

/** Every element in a rendered tree, components left unrendered. */
function elements(node: unknown): Element[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const el = node as Element;
  return [el, ...elements(el.props.children)];
}

/** Renders the page, then the one async section under its Suspense. */
async function section(searchParams: Record<string, string>) {
  const page = elements(await DiscoverPage({ searchParams: Promise.resolve(searchParams) }));
  const suspended = page.find((el) => el.props.fallback !== undefined);
  const child = suspended!.props.children as Element;
  return elements(await (child.type as (p: unknown) => Promise<unknown>)(child.props));
}

async function render() {
  return renderToStaticMarkup(await DiscoverPage({ searchParams: Promise.resolve({}) }));
}

describe("DiscoverPage header", () => {
  beforeEach(() => {
    viewer = { user: null, displayName: null, avatarUrl: null };
  });

  it("signed in: the avatar to Account beside the title, on a phone only, with the photo", async () => {
    viewer = {
      user: { id: "u1", email: "ada@example.com" },
      displayName: "Ada Lovelace",
      avatarUrl: "https://example.com/a.webp",
    };
    const html = await render();
    expect(html).toMatch(/<h1[^>]*>Discover<\/h1><a data-avatar="AL" data-avatar-url="https:\/\/example.com\/a.webp" class="md:hidden"/);
  });

  it("signed out: no avatar (the top bar is there at every width)", async () => {
    const html = await render();
    expect(html).toContain(">Discover</h1>");
    expect(html).not.toContain("data-avatar");
  });
});

describe("DiscoverPage bylines", () => {
  beforeEach(() => {
    viewer = { user: null, displayName: null, avatarUrl: null };
    popular = [{ id: "m1" }];
    picked = [{ id: "m2" }];
    found = [{ id: "m3" }];
    getBylines.mockReset().mockResolvedValue({ m1: "Ada" });
  });

  it("rows: looks up both rows' authors in one call and gives each row the names", async () => {
    const rows = (await section({})).filter((el) => el.type === DiscoverRow);

    expect(getBylines).toHaveBeenCalledTimes(1);
    expect(getBylines.mock.calls[0].slice(1)).toEqual([["m1", "m2"], undefined]);
    expect(rows.map((r) => r.props.bylines)).toEqual([{ m1: "Ada" }, { m1: "Ada" }]);
  });

  it("rows: passes the signed-in viewer, so their own meditations carry no name", async () => {
    viewer = { user: { id: "u1", email: "ada@example.com" }, displayName: null, avatarUrl: null };
    await section({});
    expect(getBylines.mock.calls[0][2]).toBe("u1");
  });

  it("results: looks up the results' authors and passes the names to the list", async () => {
    getBylines.mockResolvedValue({ m3: "Grace" });
    const list = (await section({ q: "rain" })).find((el) => el.type === MeditationListView);

    expect(getBylines.mock.calls[0].slice(1)).toEqual([["m3"], undefined]);
    expect(list?.props.bylines).toEqual({ m3: "Grace" });
  });
});
