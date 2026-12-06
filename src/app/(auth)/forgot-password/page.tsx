"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { RESET_PASSWORD_PATH, resetPasswordRedirectUrl } from "@/lib/auth/redirect";
import { authErrorMessage } from "@/lib/auth/errors";
import { useCaptcha } from "@/components/captcha";
import { AuthCard } from "@/components/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const CODE_LENGTH = 6;

/**
 * The reset email carries a 6-digit code, typed here, as sign-in's does. A link
 * would carry a PKCE code that only the browser that asked can exchange, and on a
 * phone that is often not the browser the email opens in: the installed app and
 * Safari keep separate cookies, and so does a mail app's own browser.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "code" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [codeRejected, setCodeRejected] = useState(false);
  const verifying = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const supabase = createClient();
  const captcha = useCaptcha();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy("send");
    setError(null);

    // The result is otherwise ignored: any error ("no such user", "too soon")
    // would tell a stranger whether an account exists for this address. A refused
    // CAPTCHA says nothing about the account, and means no email went, so say it.
    // redirectTo serves the link of an email sent before the template carried a code.
    const result = await supabase.auth
      .resetPasswordForEmail(email, {
        redirectTo: resetPasswordRedirectUrl(window.location.origin),
        ...captcha.take(),
      })
      .catch(() => null);

    setBusy(null);
    if (result?.error?.code === "captcha_failed") {
      setError(authErrorMessage(result.error));
      return;
    }
    setCode("");
    setSent(true);
  }

  async function verifyCode(token: string) {
    if (verifying.current) return;
    verifying.current = true;
    setError(null);
    setCodeRejected(false);
    setBusy("code");
    const { error } = await supabase.auth.verifyOtp({ email, token, type: "recovery" });
    verifying.current = false;
    if (error) {
      setBusy(null);
      setError(authErrorMessage(error));
      setCodeRejected(true);
      setCode("");
      codeInput.current?.focus();
      return;
    }
    // Signed in by the code, in this browser: the reset page asks for the new password.
    router.replace(RESET_PASSWORD_PATH);
    router.refresh();
  }

  function handleCodeChange(value: string) {
    const digits = value.replace(/\D/g, "").slice(0, CODE_LENGTH);
    setCode(digits);
    // iOS fills all six digits at once from Mail, so a full code submits itself.
    if (digits.length === CODE_LENGTH) void verifyCode(digits);
  }

  const messages = (
    <>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {captcha.problem && (
        <p aria-live="polite" className="text-sm text-muted-foreground">
          {captcha.problem}
        </p>
      )}
    </>
  );

  if (sent) {
    return (
      <AuthCard
        title="Check your email"
        description={`If an account exists for ${email}, a 6\u2011digit code is on its way`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verifyCode(code);
          }}
          className="space-y-5"
        >
          <div className="space-y-2">
            <Label htmlFor="code">Code</Label>
            <Input
              ref={codeInput}
              id="code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={CODE_LENGTH}
              placeholder="000000"
              autoFocus
              value={code}
              onChange={(e) => handleCodeChange(e.target.value)}
              aria-invalid={codeRejected || undefined}
              // The tracking trails the last digit too; the matching left padding recentres them.
              className="h-12 pl-[calc(0.75rem+0.4em)] text-center placeholder:text-muted-foreground/40 text-2xl tracking-[0.4em] tabular-nums md:text-2xl"
              required
            />
          </div>
          {messages}
          <Button
            type="submit"
            size="lg"
            className="mt-2 w-full"
            disabled={busy !== null || code.length !== CODE_LENGTH}
          >
            {busy === "code" && <Loader2 className="motion-safe:animate-spin" />}
            {busy === "code" ? "Checking…" : "Continue"}
          </Button>
        </form>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-sm">
          <button
            type="button"
            onClick={() => {
              setSent(false);
              setError(null);
              setCodeRejected(false);
            }}
            className="text-primary underline-offset-4 hover:underline"
          >
            Send a new code
          </button>
          <Link href="/login" className="text-primary underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        </div>
        <p className="mt-6 text-center text-xs text-muted-foreground">
          The code works for an hour. It isn&rsquo;t there? Check your spam folder.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      description="Enter your email and we'll send you a code to choose a new one"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            placeholder="you@example.com"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>
        {captcha.widget}
        {messages}
        <Button
          type="submit"
          size="lg"
          className="mt-2 w-full"
          disabled={busy !== null || !captcha.ready}
        >
          {busy === "send" && <Loader2 className="motion-safe:animate-spin" />}
          {busy === "send" ? "Sending…" : "Send code"}
        </Button>
      </form>
      <div className="mt-6 text-center text-sm">
        Remembered it?{" "}
        <Link href="/login" className="text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </div>
    </AuthCard>
  );
}
