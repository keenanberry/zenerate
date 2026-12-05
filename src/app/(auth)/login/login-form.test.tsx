// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { button, cleanup, click, render, type } from "@/test/dom";
import { fakeTurnstile, resetFakeTurnstile } from "@/test/fake-turnstile";

vi.mock("@marsidev/react-turnstile", () => import("@/test/fake-turnstile"));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
}));

const auth = {
  getUser: vi.fn(async () => ({ data: { user: null } })),
  signInWithOtp: vi.fn<(args: unknown) => Promise<unknown>>(async () => ({ error: null })),
  signInWithPassword: vi.fn<(args: unknown) => Promise<unknown>>(async () => ({
    error: { code: "invalid_credentials" },
  })),
  signUp: vi.fn<(args: unknown) => Promise<unknown>>(async () => ({
    data: { session: null },
    error: null,
  })),
};
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth }) }));

const { LoginForm } = await import("./login-form");

function input(root: HTMLElement, id: string) {
  return root.querySelector<HTMLInputElement>(`#${id}`)!;
}

async function submitEmail(root: HTMLElement) {
  await type(input(root, "email"), "ada@example.com");
  await click(button(root, "Continue with email"));
}

async function submitPassword(root: HTMLElement, label: string) {
  await type(input(root, "email"), "ada@example.com");
  await type(input(root, "password"), "secret123");
  await click(button(root, label));
}

beforeEach(() => {
  resetFakeTurnstile();
  vi.clearAllMocks();
});
afterEach(async () => {
  await cleanup();
  vi.unstubAllEnvs();
});

describe("LoginForm with a Turnstile site key", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA"));

  it("sends the emailed-code request with the widget's token, then resets it for the next", async () => {
    const root = await render(<LoginForm next="/library" initialError={null} />);
    expect(root.querySelector('[data-testid="turnstile"]')).not.toBeNull();

    await submitEmail(root);
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "ada@example.com",
      options: { shouldCreateUser: true, captchaToken: "tok-1" },
    });
    expect(fakeTurnstile.reset).toHaveBeenCalledTimes(1);

    // The code step's "Send a new code" goes out with a fresh token, never the spent one.
    await click(button(root, "Send a new code"));
    const resend = auth.signInWithOtp.mock.calls[1][0] as { options: { captchaToken: string } };
    expect(resend.options.captchaToken).not.toBe("tok-1");
  });

  it("sends a password sign-in with a token, and a fresh one on the retry after a failure", async () => {
    const root = await render(<LoginForm next="/library" initialError={null} />);
    await click(button(root, "Use a password instead"));
    await submitPassword(root, "Sign in");
    expect(auth.signInWithPassword).toHaveBeenLastCalledWith({
      email: "ada@example.com",
      password: "secret123",
      options: { captchaToken: "tok-2" },
    });
    expect(fakeTurnstile.reset).toHaveBeenCalledTimes(1);

    await click(button(root, "Sign in"));
    expect(auth.signInWithPassword).toHaveBeenLastCalledWith(
      expect.objectContaining({ options: { captchaToken: "tok-3" } }),
    );
  });

  it("sends a sign-up with a token", async () => {
    const root = await render(<LoginForm next="/library" initialError={null} />);
    await click(button(root, "Use a password instead"));
    await click(button(root, "Sign up"));
    await submitPassword(root, "Create account");
    expect(auth.signUp).toHaveBeenCalledWith({
      email: "ada@example.com",
      password: "secret123",
      options: { captchaToken: "tok-2" },
    });
  });

  it("holds the submit until the widget has a token", async () => {
    fakeTurnstile.solve = false;
    const root = await render(<LoginForm next="/library" initialError={null} />);
    await type(input(root, "email"), "ada@example.com");
    expect(button(root, "Continue with email").disabled).toBe(true);
    // Google needs no token.
    expect(button(root, "Continue with Google").disabled).toBe(false);
  });
});

describe("LoginForm when the widget cannot run", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "1x00000000000000000000AA"));

  it("says so calmly and lets the request go without a token, for Supabase to decide", async () => {
    fakeTurnstile.fail = true;
    const root = await render(<LoginForm next="/library" initialError={null} />);
    expect(root.textContent).toContain("We couldn't finish a quick check that you're a person.");
    await submitEmail(root);
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "ada@example.com",
      options: { shouldCreateUser: true },
    });
  });
});

describe("LoginForm without a Turnstile site key", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", ""));

  it("renders no widget and sends no token", async () => {
    const root = await render(<LoginForm next="/library" initialError={null} />);
    expect(root.querySelector('[data-testid="turnstile"]')).toBeNull();

    await submitEmail(root);
    expect(auth.signInWithOtp).toHaveBeenCalledWith({
      email: "ada@example.com",
      options: { shouldCreateUser: true },
    });

    await click(button(root, "Use a different email"));
    await click(button(root, "Use a password instead"));
    await submitPassword(root, "Sign in");
    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: "ada@example.com",
      password: "secret123",
      options: {},
    });

    await click(button(root, "Sign up"));
    await click(button(root, "Create account"));
    expect(auth.signUp).toHaveBeenCalledWith({
      email: "ada@example.com",
      password: "secret123",
      options: {},
    });
  });
});
