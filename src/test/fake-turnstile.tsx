/**
 * Stands in for `@marsidev/react-turnstile` in tests:
 * `vi.mock("@marsidev/react-turnstile", () => import("@/test/fake-turnstile"))`.
 * Each widget solves at once with `tok-1`, `tok-2`, ..., one token per mount and per
 * reset, unless `fakeTurnstile.solve` is false. With `fakeTurnstile.fail`, each widget
 * reports an error instead, as Turnstile does when it cannot run.
 */
import { useEffect, useImperativeHandle } from "react";
import { vi } from "vitest";

export const fakeTurnstile = {
  solve: true,
  fail: false,
  issued: 0,
  reset: vi.fn(),
};

export function resetFakeTurnstile() {
  fakeTurnstile.solve = true;
  fakeTurnstile.fail = false;
  fakeTurnstile.issued = 0;
  fakeTurnstile.reset.mockClear();
}

export function Turnstile({
  ref,
  onSuccess,
  onError,
}: {
  ref?: React.Ref<{ reset: () => void }>;
  onSuccess?: (token: string) => void;
  onError?: (code: string) => void;
}) {
  const issue = () => {
    if (fakeTurnstile.fail) onError?.("110200");
    else if (fakeTurnstile.solve) onSuccess?.(`tok-${++fakeTurnstile.issued}`);
  };
  useImperativeHandle(ref, () => ({
    reset: () => {
      fakeTurnstile.reset();
      issue();
    },
  }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(issue, []);
  return <div data-testid="turnstile" />;
}
