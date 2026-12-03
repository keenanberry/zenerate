"use client";

import { useEffect } from "react";

/**
 * iOS Safari matches `:active` only on an element with a touch listener on
 * it or an ancestor, so without one no row lights under a finger. One empty,
 * passive listener on the document is enough for the whole app and costs
 * nothing: it never blocks scrolling. Mounted once, in the root layout.
 */
export function ActiveStates() {
  useEffect(() => {
    const noop = () => {};
    document.addEventListener("touchstart", noop, { passive: true });
    return () => document.removeEventListener("touchstart", noop);
  }, []);

  return null;
}
