"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { useTheme } from "next-themes";

const FAILED =
  "We couldn't finish a quick check that you're a person. If continuing doesn't work, reload the page.";
const EXPIRED = "The check that you're a person timed out. It's renewing; this takes a moment.";

/**
 * Cloudflare Turnstile in front of Supabase's own CAPTCHA (ZEN-37). With CAPTCHA on in
 * Supabase → Attack Protection, every `signUp`, `signInWithPassword`, `signInWithOtp` and
 * `resetPasswordForEmail` must carry a fresh `captchaToken`, or it is refused. Unset, no
 * widget renders and no token is sent, so local Supabase (which has no CAPTCHA) works as
 * before. NEXT_PUBLIC_ is inlined at build time: read it by its full name.
 */
function siteKey(): string | null {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || null;
}

export type Captcha = {
  /** False when no site key is set: nothing renders, nothing is sent. */
  enabled: boolean;
  /**
   * Whether a submit can go now: always without a site key, else once a token is in. If
   * the widget cannot run at all (Cloudflare unreachable or blocked, a hostname it does
   * not know), the submit goes without one and Supabase decides: refused only while it
   * enforces CAPTCHA, so a page is never stuck before then.
   */
  ready: boolean;
  /** A calm sentence when the check failed or lapsed, else null. */
  problem: string | null;
  /** The widget, to render inside the form; null without a site key. */
  widget: React.ReactNode;
  /**
   * The auth call's extra options: `{ captchaToken }`, or nothing without a site key.
   * A token is single-use, so taking it also resets the widget for the next try.
   */
  take: () => { captchaToken?: string };
};

export function useCaptcha(): Captcha {
  const key = siteKey();
  const ref = useRef<TurnstileInstance>(null);
  const [token, setToken] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "light" ? "light" : "dark";

  const onToken = useCallback((t: string | null) => {
    setToken(t);
    if (t) {
      setProblem(null);
      setFailed(false);
    }
  }, []);

  const onProblem = useCallback((p: string, failure: boolean) => {
    setProblem(p);
    setFailed(failure);
  }, []);

  const take = useCallback(() => {
    if (!key) return {};
    const captchaToken = token ?? undefined;
    setToken(null);
    ref.current?.reset();
    return captchaToken ? { captchaToken } : {};
  }, [key, token]);

  const widget = key ? (
    <CaptchaWidget
      // A theme switch draws a new widget in the new colours; it issues a new token.
      key={theme}
      ref={ref}
      siteKey={key}
      theme={theme}
      onToken={onToken}
      onProblem={onProblem}
    />
  ) : null;

  return { enabled: !!key, ready: !key || token !== null || failed, problem, widget, take };
}

function CaptchaWidget({
  ref,
  siteKey,
  theme,
  onToken,
  onProblem,
}: {
  ref: React.Ref<TurnstileInstance>;
  siteKey: string;
  theme: "light" | "dark";
  onToken: (token: string | null) => void;
  /** `failure`: the widget gave up (no token is coming), as against a lapse it renews. */
  onProblem: (problem: string, failure: boolean) => void;
}) {
  // The token belongs to this widget: one step's widget unmounting (the login page
  // swaps forms) must not leave a token the next widget never issued.
  useEffect(() => () => onToken(null), [onToken]);
  // Hidden, the widget is an empty box, and a form's space-y gap around it would open a
  // blank line; it takes its gap only while Cloudflare asks the visitor to do something.
  const [shown, setShown] = useState(false);

  return (
    <Turnstile
      ref={ref}
      siteKey={siteKey}
      options={{
        theme,
        // Shown only if Cloudflare needs the visitor to do something; most never see it.
        appearance: "interaction-only",
        // Full width of the form, down to Turnstile's 300px minimum, so it fits a phone.
        size: "flexible",
        refreshExpired: "auto",
      }}
      onBeforeInteractive={() => setShown(true)}
      onAfterInteractive={() => setShown(false)}
      onSuccess={(t) => {
        setShown(false);
        onToken(t);
      }}
      onExpire={() => {
        onToken(null);
        onProblem(EXPIRED, false);
      }}
      onError={() => {
        onToken(null);
        onProblem(FAILED, true);
      }}
      onTimeout={() => {
        onToken(null);
        onProblem(FAILED, true);
      }}
      onUnsupported={() => onProblem(FAILED, true)}
      className={shown ? undefined : "my-0!"}
    />
  );
}
