import { describe, expect, it, vi } from "vitest";
import {
  applyBookmarkIntent,
  bookmarkIntent,
  signInHref,
  signInHrefFor,
  withBookmarkIntent,
  withoutBookmarkIntent,
} from "./return-to";
import { safeNextPath } from "./redirect";

const ID = "aaaa0001-0000-0000-0000-000000000001";

describe("signInHref", () => {
  it("returns to the page, query and all", () => {
    expect(signInHref("/discover?q=sleep&tag=rest")).toBe(
      "/login?next=%2Fdiscover%3Fq%3Dsleep%26tag%3Drest",
    );
  });
});

describe("signInHrefFor", () => {
  it("carries the meditation page as next", () => {
    expect(signInHrefFor(`/meditation/${ID}`)).toBe(`/login?next=%2Fmeditation%2F${ID}`);
    expect(signInHrefFor("/discover", "?q=sleep")).toBe("/login?next=%2Fdiscover%3Fq%3Dsleep");
  });

  it("keeps the plain link from the landing page and the auth pages", () => {
    for (const path of ["/", "/login", "/auth/callback", "/forgot-password", "/reset-password"]) {
      expect(signInHrefFor(path)).toBe("/login");
    }
  });

  it("round-trips through safeNextPath", () => {
    const next = new URL(signInHrefFor("/discover", "?q=a&tag=rest"), "http://x").searchParams.get(
      "next",
    );
    expect(safeNextPath(next, "/library")).toBe("/discover?q=a&tag=rest");
  });
});

describe("bookmark intent", () => {
  it("is added to the page's own query and read back from next", () => {
    const next = withBookmarkIntent("/discover?q=sleep", ID);
    expect(next).toBe(`/discover?q=sleep&bookmark=${ID}`);
    expect(bookmarkIntent(next)).toBe(ID);
    expect(bookmarkIntent(withBookmarkIntent(`/meditation/${ID}`, ID))).toBe(ID);
  });

  it("is absent, or ignored when it is not a meditation id", () => {
    expect(bookmarkIntent("/library")).toBeNull();
    expect(bookmarkIntent("/discover?bookmark=%3Cscript%3E")).toBeNull();
  });
});

describe("withoutBookmarkIntent", () => {
  it("drops the intent and keeps the rest of the query", () => {
    expect(withoutBookmarkIntent(`/discover?q=sleep&bookmark=${ID}`)).toBe("/discover?q=sleep");
    expect(withoutBookmarkIntent(`/meditation/${ID}?bookmark=${ID}`)).toBe(`/meditation/${ID}`);
  });

  it("leaves a path with no intent as it is", () => {
    expect(withoutBookmarkIntent("/discover?q=a%20b")).toBe("/discover?q=a%20b");
    expect(withoutBookmarkIntent("/library")).toBe("/library");
  });
});

describe("applyBookmarkIntent", () => {
  it("drops the parameter, keeping the rest, then saves once", () => {
    const replace = vi.fn();
    const save = vi.fn();
    const location = { pathname: "/discover", search: `?q=sleep&bookmark=${ID}`, hash: "" };
    expect(applyBookmarkIntent(location, replace, save)).toBe(ID);
    expect(replace).toHaveBeenCalledWith("/discover?q=sleep");
    expect(save).toHaveBeenCalledExactlyOnceWith(ID);

    // After the replace the address has no intent, so a re-run or a reload does nothing.
    expect(applyBookmarkIntent({ pathname: "/discover", search: "?q=sleep" }, replace, save)).toBeNull();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("leaves a bare path on the meditation page", () => {
    const replace = vi.fn();
    applyBookmarkIntent({ pathname: `/meditation/${ID}`, search: `?bookmark=${ID}` }, replace, vi.fn());
    expect(replace).toHaveBeenCalledWith(`/meditation/${ID}`);
  });

  it("drops a malformed intent without saving", () => {
    const replace = vi.fn();
    const save = vi.fn();
    expect(applyBookmarkIntent({ pathname: "/discover", search: "?bookmark=nope" }, replace, save)).toBeNull();
    expect(replace).toHaveBeenCalledWith("/discover");
    expect(save).not.toHaveBeenCalled();
  });
});
