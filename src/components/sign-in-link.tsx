"use client";

import type { ComponentProps } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signInHrefFor } from "@/lib/auth/return-to";

/**
 * A link to /login that brings you back to this page, query and all, once
 * signed in (card ZEN-33). The href carries the path, which the server can
 * render; a plain click reads the query from the address bar at that moment,
 * so filters changed since the page loaded (Discover's search) come back too.
 * Reading it with useSearchParams instead would need a Suspense boundary on
 * every page that renders the header.
 */
export function SignInLink({ onClick, ...props }: Omit<ComponentProps<typeof Link>, "href">) {
  const pathname = usePathname();
  const router = useRouter();

  return (
    <Link
      {...props}
      href={signInHrefFor(pathname)}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        router.push(signInHrefFor(window.location.pathname, window.location.search));
      }}
    />
  );
}
