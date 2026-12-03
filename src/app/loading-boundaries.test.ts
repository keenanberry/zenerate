import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const APP = join(process.cwd(), "src/app");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? [path, ...walk(path)] : [];
  });
}

function has(dir: string, file: string) {
  return readdirSync(dir).includes(file);
}

/**
 * A prefetch renders only down to the first loading state in the part of the
 * tree that changes, and that state is what a tap shows. A loading.tsx with
 * pages below its folder would stand in for those pages too (the Library's
 * for Favorites, Create's for the studio), so each one keeps to its own page;
 * an index page that has siblings goes in a route group with its loading.
 */
describe("loading states", () => {
  it("each stands for one page, with no other page below it", () => {
    const loadingDirs = [APP, ...walk(APP)].filter((dir) => has(dir, "loading.tsx"));
    expect(loadingDirs.length).toBeGreaterThan(0);
    const wrapped = loadingDirs.flatMap((dir) =>
      walk(dir)
        .filter((sub) => has(sub, "page.tsx"))
        .map((sub) => `${relative(APP, dir)} wraps ${relative(APP, sub)}`),
    );
    expect(wrapped).toEqual([]);
  });
});
