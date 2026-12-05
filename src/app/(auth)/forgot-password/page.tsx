"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { resetPasswordRedirectUrl } from "@/lib/auth/redirect";
import { authErrorMessage } from "@/lib/auth/errors";
import { useCaptcha } from "@/components/captcha";
import { AuthCard } from "@/components/auth-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const supabase = createClient();
  const captcha = useCaptcha();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    // The result is otherwise ignored: any error ("no such user", "too soon")
    // would tell a stranger whether an account exists for this address. A refused
    // CAPTCHA says nothing about the account, and means no email went, so say it.
    const result = await supabase.auth
      .resetPasswordForEmail(email, {
        redirectTo: resetPasswordRedirectUrl(window.location.origin),
        ...captcha.take(),
      })
      .catch(() => null);

    setLoading(false);
    if (result?.error?.code === "captcha_failed") {
      setError(authErrorMessage(result.error));
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <AuthCard
        title="Check your email"
        description="If an account exists for that email, a reset link has been sent."
      >
        <p className="text-center text-sm text-muted-foreground">
          The link works for an hour. Open it in this browser.
        </p>
        <div className="mt-6 text-center text-sm">
          <Link href="/login" className="text-primary underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      description="Enter your email and we'll send you a link to choose a new one"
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
        <Button
          type="submit"
          size="lg"
          className="mt-2 w-full"
          disabled={loading || !captcha.ready}
        >
          {loading ? "Sending..." : "Send reset link"}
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
