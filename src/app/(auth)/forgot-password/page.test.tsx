// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, cleanup, click, render, type } from "@/test/dom";
import { fakeTurnstile, resetFakeTurnstile } from "@/test/fake-turnstile";

vi.mock("@marsidev/react-turnstile", () => import("@/test/fake-turnstile"));

const resetPasswordForEmail = vi.fn<
  (email: string, options: unknown) => Promise<{ error: { code: string } | null }>
>(async () => ({ error: null }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { resetPasswordForEmail } }),
}));

const { default: ForgotPasswordPage } = await import("./page");

async function submit(root: HTMLElement) {
  await type(root.querySelector<HTMLInputElement>("#email")!, "ada@example.com");
  await click(button(root, "Send reset link"));
}

beforeEach(() => {
  resetFakeTurnstile();
  vi.clearAllMocks();
});
afterEach(async () => {
  await cleanup();
  vi.unstubAllEnvs();
});

describe("ForgotPasswordPage", () => {
  it("sends the widget's token with the reset request, and resets the widget", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
    const root = await render(<ForgotPasswordPage />);
    await submit(root);
    expect(resetPasswordForEmail).toHaveBeenCalledWith("ada@example.com", {
      redirectTo: expect.stringContaining("/auth/callback"),
      captchaToken: "tok-1",
    });
    expect(fakeTurnstile.reset).toHaveBeenCalledTimes(1);
    expect(root.textContent).toContain("Check your email");
  });

  it("says so when the check is refused, since no email went", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
    resetPasswordForEmail.mockResolvedValueOnce({ error: { code: "captcha_failed" } });
    const root = await render(<ForgotPasswordPage />);
    await submit(root);
    expect(root.textContent).not.toContain("Check your email");
    expect(root.querySelector('[role="alert"]')?.textContent).toMatch(/confirm you're a person/);
  });

  it("holds the submit until the widget has a token", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA");
    fakeTurnstile.solve = false;
    const root = await render(<ForgotPasswordPage />);
    expect(button(root, "Send reset link").disabled).toBe(true);
  });

  it("without a site key, renders no widget and sends no token", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    const root = await render(<ForgotPasswordPage />);
    expect(root.querySelector('[data-testid="turnstile"]')).toBeNull();
    await submit(root);
    expect(resetPasswordForEmail).toHaveBeenCalledWith("ada@example.com", {
      redirectTo: expect.stringContaining("/auth/callback"),
    });
  });
});
