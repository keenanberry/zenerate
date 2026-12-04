import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const path = vi.hoisted(() => ({ value: "/library" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.value, useRouter: () => ({}) }));
vi.mock("next-themes", () => ({ useTheme: () => ({ setTheme: () => {}, resolvedTheme: "dark" }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({}) }));

const { Nav } = await import("./nav");

/** The class list of the bar's outermost element. */
function headerClasses(html: string): string[] {
  return (/^<header class="([^"]*)"/.exec(html)?.[1] ?? "").split(/\s+/);
}

describe("Nav", () => {
  it("app, signed in: nothing below md, the sections and the avatar from md", () => {
    const html = renderToStaticMarkup(
      <Nav isSignedIn variant="app" avatar={{ initials: "AL", avatarUrl: null }} />,
    );
    const classes = headerClasses(html);
    // The whole bar is hidden below md: no wordmark-only strip on a phone.
    expect(classes).toContain("hidden");
    expect(classes).toContain("md:block");
    expect(html).toContain('aria-label="Primary"');
    expect(html).toContain('aria-label="Account"');
    expect(html).not.toContain("Sign out");
  });

  it("app, signed out: the full site bar at every width", () => {
    path.value = "/discover";
    const html = renderToStaticMarkup(<Nav isSignedIn={false} variant="app" />);
    const classes = headerClasses(html);
    expect(classes).not.toContain("hidden");
    expect(html).toContain("zenerate");
    expect(html).toContain('href="/discover"');
    // Sign-in comes back to the page it was tapped on.
    expect(html).toContain('href="/login?next=%2Fdiscover"');
    expect(html).toContain("Toggle theme");
    // Labelled at every width on a phone, not icons with sr-only names.
    expect(html).toMatch(/href="\/discover"[^>]*>.*?<span>Discover<\/span><\/a>/);
    expect(html).toMatch(/href="\/login\?next=%2Fdiscover"[^>]*>.*?Sign in<\/a>/);
  });

  it("site, signed out on the landing page: sign-in lands in the Library", () => {
    path.value = "/";
    const html = renderToStaticMarkup(<Nav isSignedIn={false} variant="site" />);
    expect(html).toMatch(/href="\/login"[^>]*>.*?Sign in<\/a>/);
  });

  it("site, signed in: the full bar at every width", () => {
    const html = renderToStaticMarkup(<Nav isSignedIn variant="site" />);
    expect(headerClasses(html)).not.toContain("hidden");
    expect(html).toContain("Sign out");
  });
});
