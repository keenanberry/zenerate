import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMeditation } from "@/lib/meditation/actions";
import { AudioSection } from "@/components/audio-section";
import { ScriptPlaybackProvider } from "@/components/script-playback";
import {
  MeditationPageProvider,
  ScriptDisclosure,
} from "@/components/meditation-page";
import { MeditationParentLink } from "@/components/back-origin";
import { MeditationCover } from "@/components/meditation-cover";
import { MeditationDetails } from "@/components/meditation-details";
import { getQuotaUsage, isFreeRetryAvailable } from "@/lib/audio/quota";
import { meditationMetadata, siteUrl } from "@/lib/seo/metadata";
import { getMeditationChatId } from "@/lib/chat/actions";
import { metaLine } from "@/lib/meditation/meta";
import { reportHref } from "@/lib/meditation/report";
import {
  MeditationVersions,
  preloadMeditationVersions,
} from "@/components/meditation-versions";
import { MeditationRatings } from "@/components/meditation-ratings";
import { getOwnRating, getRatingStats, hasListened } from "@/lib/meditation/ratings";
import { getSessionUser } from "@/lib/profile/viewer";
import { getBylines } from "@/lib/profile/authors";

// One read per request, shared by generateMetadata and the page. React's
// cache is scoped to this request's render and keeps nothing between viewers;
// the read stays cookie-bound and the route stays dynamic. Do not swap it for
// unstable_cache, "use cache" or revalidate: the result carries a signed audio
// URL minted for this viewer (see src/lib/audio/signed-url.ts).
const loadMeditation = cache(getMeditation);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    return meditationMetadata(await loadMeditation(id));
  } catch {
    return meditationMetadata(null);
  }
}

export default async function MeditationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  let meditation;
  try {
    meditation = await loadMeditation(id);
  } catch {
    notFound();
  }

  const supabase = await createClient();
  // The request's user: the layout already asked Supabase Auth, and
  // loadMeditation shares that answer through React's cache.
  const user = await getSessionUser();
  // Signed out, the row carries no user_id (anon cannot read it), so both
  // sides would be undefined: test for a user first.
  const isOwner = !!user && user.id === meditation.user_id;
  const hasAudio = meditation.status === "completed" && !!meditation.audio_url;

  // Ratings (card ZEN-6): a public, finished meditation shows its average to
  // everyone, and a signed-in listener who is not the owner can rate it once
  // they have listened. A failed read hides the ratings rather than the page.
  const rateable = meditation.is_public && meditation.status === "completed";
  const canRate = rateable && !!user && !isOwner;

  // The owner's earlier versions render below, in their own component: start
  // that read now so it runs beside these rather than after them.
  if (isOwner) preloadMeditationVersions(meditation.id);

  // Everything below needs only the meditation and the user, so it is read
  // at once rather than one request after another.
  const [quota, freeRetry, chatId, ratingStats, ownRating, listened, bylines] = await Promise.all([
    user && isOwner
      ? getQuotaUsage(user.id, supabase)
      : { used: 0, limit: 0, remaining: 0, resetsAt: new Date().toISOString() },
    user && isOwner && meditation.status === "failed"
      ? isFreeRetryAvailable(meditation.id, user.id, supabase)
      : { available: false, eventId: null },
    isOwner ? getMeditationChatId(meditation.id) : null,
    rateable
      ? getRatingStats(supabase, [meditation.id])
          .then((stats) => stats.get(meditation.id) ?? null)
          .catch((err) => {
            console.error("Could not load rating stats:", err);
            return undefined;
          })
      : undefined,
    canRate
      ? getOwnRating(supabase, user.id, meditation.id)
          .then((own) => (own.ok ? own.value : undefined))
          .catch((err) => {
            console.error("Could not load own rating:", err);
            return undefined;
          })
      : null,
    // A counted play of it, so the stars show only after a listen. A failed
    // read hides them until a listen on this page, rather than the page.
    canRate
      ? hasListened(supabase, user.id, meditation.id).catch((err) => {
          console.error("Could not read plays:", err);
          return false;
        })
      : false,
    // Who made it, on a public meditation that is not the viewer's own: the
    // owner's own name on their own page says nothing.
    meditation.is_public && !isOwner
      ? getBylines(supabase, [meditation.id], user?.id)
      : ({} as Record<string, string>),
  ]);
  const length = meditation.settings?.duration
    ? `${meditation.settings.duration} min`
    : undefined;

  return (
    // A 48rem column: the header beside a 160px cover from `sm`, and a 65ch
    // script under it. The shell's grid width would leave both adrift.
    <div className="mx-auto max-w-3xl space-y-8">
      <MeditationPageProvider
        meditationId={meditation.id}
        isFavorited={meditation.is_favorited ?? false}
        // Unknown own rating (a failed read): no stars and no prompt, rather
        // than asking someone who has already rated.
        rating={{
          canRate: canRate && ownRating !== undefined,
          stars: ownRating?.stars ?? null,
          ratedAt: ownRating?.updated_at ?? null,
          listened,
        }}
      >
        <ScriptPlaybackProvider>
          <div className="space-y-3">
            {/* Back to the list it was opened from; without a record, the
                owner's Library or, for everyone else, Discover. */}
            <MeditationParentLink meditationId={meditation.id} isOwner={isOwner} />

            {/* The cover runs full width on a phone, as album art does; from
                `sm` it sits at 160px beside the details. */}
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-8">
              <MeditationCover
                id={meditation.id}
                tags={meditation.tags ?? []}
                title={meditation.title}
                size={320}
                coverUrl={meditation.cover_url}
                // Full width above the fold on a phone: the page's LCP image.
                preload
                className="h-auto w-full sm:size-40"
              />
              <div className="min-w-0 flex-1">
                <MeditationDetails
                  meditationId={meditation.id}
                  title={meditation.title}
                  description={meditation.description}
                  tags={meditation.tags ?? []}
                  meta={length}
                  byline={bylines[meditation.id]}
                  isPublic={isOwner && hasAudio ? meditation.is_public : null}
                  ratingStats={ratingStats}
                  // Save for later (card ZEN-8): anyone may see it on a
                  // public, finished meditation; signed out it asks them to
                  // sign in. The owner may save their own, as with favorites.
                  bookmark={
                    rateable
                      ? { isBookmarked: meditation.is_bookmarked ?? false, isSignedIn: !!user }
                      : null
                  }
                  menu={{
                    meditationId: meditation.id,
                    title: meditation.title,
                    isSignedIn: !!user,
                    isOwner,
                    chatId,
                    hasAudio,
                    // Anyone but the owner can report a public meditation;
                    // the operator unlists it by hand (task 53).
                    reportHref:
                      !isOwner && meditation.is_public
                        ? reportHref(meditation, siteUrl)
                        : null,
                    isPublic: meditation.is_public,
                    siteUrl: siteUrl.href,
                    coverUrl: meditation.cover_url,
                  }}
                >
                  {/* No status badge: a meditation's state is its audio, and
                      this says it, Play or otherwise (task 54). */}
                  <AudioSection
                    meditation={meditation}
                    isOwner={isOwner}
                    isSignedIn={!!user}
                    quota={quota}
                    freeRetryEventId={freeRetry.eventId}
                    meta={metaLine({ tags: meditation.tags, settings: meditation.settings })}
                  />
                </MeditationDetails>
              </div>
            </div>
          </div>

          {meditation.script && <ScriptDisclosure script={meditation.script} />}
        </ScriptPlaybackProvider>

        {/* The count and the listener's own stars, below the script so the
            header carries only the average (card ZEN-10). */}
        <MeditationRatings title={meditation.title} stats={ratingStats} />
      </MeditationPageProvider>

      {isOwner && <MeditationVersions meditationId={meditation.id} title={meditation.title} />}
    </div>
  );
}
