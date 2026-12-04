import { safeNextPath } from "@/lib/auth/redirect";
import { loginErrorMessage } from "@/lib/auth/errors";
import { bookmarkIntent } from "@/lib/auth/return-to";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  const returnTo = safeNextPath(next ?? null, "/library");
  return (
    <LoginForm
      next={returnTo}
      reason={bookmarkIntent(returnTo) ? "Sign in to save this bookmark" : null}
      initialError={loginErrorMessage(error ?? null)}
    />
  );
}
