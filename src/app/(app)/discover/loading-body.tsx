"use client";

import { useSearchParams } from "next/navigation";
import { hasActiveFilters, parseDiscoverFilters } from "@/lib/meditation/discover";

/**
 * What Discover's loading state shows under the search bar, chosen as the
 * page chooses it: a link with filters (a tag on a meditation's page) opens
 * on results, so it pulses results rather than the categories and shelves.
 * The URL is already the new one while the loading state shows.
 */
export function DiscoverLoadingBody({
  browse,
  results,
}: {
  browse: React.ReactNode;
  results: React.ReactNode;
}) {
  const params = useSearchParams();
  const filters = parseDiscoverFilters(Object.fromEntries(params.entries()));
  return hasActiveFilters(filters) ? results : browse;
}
