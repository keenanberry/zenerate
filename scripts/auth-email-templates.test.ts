import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Supabase renders these with Go templates. The dashboard copy for
// production is pasted by hand from these files, and the local config
// points at them, so the two must keep the variables Supabase fills in.
// Every one carries a 6-digit code, never a link (task 57; the reset since ZEN-37), so
// it works in the installed iPhone app: sign-up and sign-in on /login, the reset on
// /forgot-password.
const TEMPLATES = {
  confirmation: {
    path: "supabase/templates/confirmation.html",
    subject: "Your Zenerate sign-up code",
  },
  magic_link: {
    path: "supabase/templates/magic_link.html",
    subject: "Your Zenerate sign-in code",
  },
  recovery: {
    path: "supabase/templates/recovery.html",
    subject: "Reset your Zenerate password",
  },
} as const;

function configSection(name: string): Record<string, string> {
  const toml = readFileSync("supabase/config.toml", "utf8");
  const match = toml.match(
    new RegExp(`^\\[auth\\.email\\.template\\.${name}\\]\\n((?:[^\\[\\n][^\\n]*\\n)*)`, "m"),
  );
  const body = match?.[1] ?? "";
  return Object.fromEntries(
    [...body.matchAll(/^(\w+)\s*=\s*"([^"]*)"/gm)].map((m) => [m[1], m[2]]),
  );
}

describe.each(Object.entries(TEMPLATES))("%s template", (name, { path, subject }) => {
  it("exists and carries every variable Supabase substitutes", () => {
    expect(existsSync(path)).toBe(true);
    const html = readFileSync(path, "utf8");
    expect(html.match(/\{\{ \.Token \}\}/g)).toHaveLength(1);
    expect(html).not.toContain("{{ .ConfirmationURL }}");
    expect(html).toContain("{{ .Email }}");
    expect(html).toContain("{{ .SiteURL }}");
  });

  it("names the product and nothing about Supabase", () => {
    const html = readFileSync(path, "utf8");
    expect(html).toContain("Zenerate");
    expect(html.toLowerCase()).not.toContain("supabase");
    expect(html.toLowerCase()).not.toContain("powered by");
  });

  it("is wired into the local config with its subject", () => {
    expect(configSection(name)).toEqual({ subject, content_path: `./${path}` });
  });
});
