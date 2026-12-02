import { cache } from "react";
import { getMeditationVersions } from "@/lib/meditation/actions";
import { VersionSwitcher } from "@/components/version-switcher";

// One read per request, so the page can start it before this renders (see
// preloadMeditationVersions). Request-scoped only: the versions carry signed
// audio URLs, so never cache them across requests.
const loadVersions = cache(getMeditationVersions);

/**
 * Starts the versions read early, beside the page's own reads; the component
 * then awaits the same promise. A failure surfaces when the component renders,
 * as it did before.
 */
export function preloadMeditationVersions(meditationId: string) {
  void loadVersions(meditationId).catch(() => {});
}

/**
 * The owner's archived versions of a meditation. Renders nothing when there
 * are none, and nothing for anyone else: meditation_versions is owner-only
 * under RLS, so a visitor's read comes back empty even on a public meditation.
 */
export async function MeditationVersions({
  meditationId,
  title,
}: {
  meditationId: string;
  title: string;
}) {
  const versions = await loadVersions(meditationId);
  if (versions.length === 0) return null;

  return <VersionSwitcher meditationId={meditationId} title={title} versions={versions} />;
}
