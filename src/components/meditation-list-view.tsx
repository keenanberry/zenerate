"use client";

import { MeditationCard } from "@/components/meditation-card";
import { MeditationTrackList } from "@/components/meditation-track-list";
import { useView } from "@/components/view-context";
import type { MeditationWithMeta } from "@/lib/meditation/types";

interface MeditationListViewProps {
  meditations: MeditationWithMeta[];
  showFavorite?: boolean;
  showVisibility?: boolean;
  /** The author's name by meditation id, leading each meta line it applies to. */
  bylines?: Record<string, string>;
}

export function MeditationListView({
  meditations,
  showFavorite = true,
  showVisibility = false,
  bylines,
}: MeditationListViewProps) {
  const { view } = useView();

  if (view === "grid") {
    return (
      // The collection grid's columns and rhythm, so the two tabs match.
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
        {meditations.map((m) => (
          <MeditationCard
            key={m.id}
            meditation={m}
            showFavorite={showFavorite}
            showVisibility={showVisibility}
            byline={bylines?.[m.id]}
          />
        ))}
      </div>
    );
  }

  return (
    <MeditationTrackList
      meditations={meditations}
      showFavorite={showFavorite}
      showVisibility={showVisibility}
      bylines={bylines}
    />
  );
}
