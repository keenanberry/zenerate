import {
  tool,
  type InferUITools,
  type ModelMessage,
  type UIDataTypes,
  type UIMessage,
} from "ai";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as Sentry from "@sentry/nextjs";
import { z } from "zod";
import { findMalformedMarkers, parseMeditationText } from "@/lib/meditation/parser";
import { estimateDuration } from "@/lib/meditation/duration";
import { findPacingIssues, pacingNote } from "@/lib/meditation/pacing";
import { SOUND_EFFECTS } from "@/lib/meditation/sounds";
import { SOUND_NAMES, soundPreview } from "@/lib/meditation/sound-previews";
import { MEDITATION_TYPES, TAGS } from "@/lib/meditation/tags";
import { AMBIENCE_IDS } from "@/lib/meditation/ambience";
import type { MeditationSettings } from "@/lib/meditation/types";
import { checkRenderScript } from "@/lib/audio/render-bounds";
import { generateCover } from "@/lib/cover/generate";
import { COVER_CAP, getDailyCoverLimit } from "@/lib/cover/model";
import { isQuotaExempt } from "@/lib/audio/quota";
import { COVER_STYLE_NAMES, MAX_SUBJECT_CHARS } from "@/lib/cover/prompt";
import { storeCover } from "@/lib/cover/store";
import { COVER_STYLE_RULES, photographMinorWord } from "@/lib/cover/subject";
import { createClient as createServiceClient } from "@/lib/supabase/service-role";
import { MAKE_AUDIO_REPLY } from "./replies";
import { strictInput } from "./strict-schema";
import { LimitReached } from "./stream-errors";

/**
 * What the route hands each server tool. The client is the caller's
 * RLS-bound server client, never service-role: every write below is one the
 * owner could make themselves.
 */
const studioContextSchema = z.object({
  supabase: z.custom<SupabaseClient>(
    (value) => typeof value === "object" && value !== null,
  ),
  userId: z.string(),
  chatId: z.string(),
});

export type StudioToolContext = z.infer<typeof studioContextSchema>;

/**
 * How far an estimate may sit from the target before the model is told to
 * rewrite: 2 minutes or 15%, whichever is larger. The one place this lives.
 * Tight enough to catch the real misses (long sessions landing at 68-85% of
 * target before task 16's prompt fix), loose enough that an ordinary draft,
 * 91-106% after it, is never rewritten just for timing (task 41).
 */
export const LENGTH_TOLERANCE = { minutes: 2, ratio: 0.15 };

export function lengthToleranceSeconds(targetSeconds: number): number {
  return Math.max(LENGTH_TOLERANCE.minutes * 60, targetSeconds * LENGTH_TOLERANCE.ratio);
}

/**
 * A script's estimated length against a target, judged by LENGTH_TOLERANCE:
 * what reviewScript asks a rewrite for, and what scripts/eval-studio.ts scores.
 */
export function checkLength(script: string, durationMinutes: number) {
  const estimatedSeconds = estimateDuration(script).totalSeconds;
  const targetSeconds = durationMinutes * 60;
  const offBy = estimatedSeconds - targetSeconds;
  return {
    estimatedSeconds,
    targetSeconds,
    offBy,
    within: Math.abs(offBy) <= lengthToleranceSeconds(targetSeconds),
  };
}

export const writeScriptInput = z.object({
  durationMinutes: z
    .number()
    .int()
    .min(1)
    .max(90)
    .describe("The target length in minutes. 10 when the person did not say."),
  script: z
    .string()
    .min(1)
    .max(30000)
    .describe("The complete script in the markup format. Always the whole script, never a fragment."),
});

export const setDetailsInput = z.object({
  title: z.string().trim().min(1).max(80).describe("A short, evocative title."),
  description: z
    .string()
    .trim()
    .min(1)
    .max(300)
    .describe("One or two sentences on what the meditation is for."),
  // About half of calls send one comma-separated string ("breathwork,inner-peace")
  // instead of an array, and a validation failure costs the agent a retry step.
  // Split it here; each value still has to be in the vocabulary.
  tags: z
    .preprocess(
      (value) =>
        typeof value === "string"
          ? [...new Set(value.split(",").map((tag) => tag.trim()).filter(Boolean))]
          : value,
      z.array(z.enum(TAGS)).min(2).max(5),
    )
    .describe("2 to 5 tags from the vocabulary."),
  type: z.enum(MEDITATION_TYPES),
  durationMinutes: z.number().int().min(1).max(90).describe("The target length in minutes."),
});

export const previewSoundsInput = z.object({
  sounds: z
    .array(z.enum(SOUND_NAMES))
    .min(1)
    .max(SOUND_NAMES.length)
    .describe("The sound files to play, by file name. Every sound when they ask what is available."),
});

const AMBIENT_BEDS = AMBIENCE_IDS.filter((id) => id !== "none") as [
  Exclude<(typeof AMBIENCE_IDS)[number], "none">,
  ...Exclude<(typeof AMBIENCE_IDS)[number], "none">[],
];

export const offerAudioInput = z.object({
  ambience: z
    .enum(AMBIENT_BEDS)
    // Strict tools send every property, so "none" is null. Saved chats from
    // before strict mode left it out, and validateUIMessages re-reads them.
    .nullish()
    .describe(
      "A background bed that suits this meditation, preselected on the card. null when none clearly fits, and on a re-render unless the person asked for a different background: the card keeps their last choice. The person picks either way.",
    ),
});

export const makeCoverInput = z.object({
  subject: z
    .string()
    .trim()
    .min(3)
    .max(MAX_SUBJECT_CHARS)
    .describe(
      "What the picture shows, in one or two sentences of your own words: one clear subject and its setting and light. Never the person's words verbatim.",
    ),
  style: z
    .enum(COVER_STYLE_NAMES)
    .default("photograph")
    .describe(`How it is drawn. ${COVER_STYLE_RULES}`),
});

/** Postgres integer max: a daily cover cap the reserve RPC can never reach. */
const NO_COVER_CAP = 2147483647;

const COVER_DAILY_CAP_REACHED =
  "This account has made today's covers, the most it can make in a day. The meditation keeps the cover it has for now; a new one can be made tomorrow. Tell the person in one plain sentence.";

const COVER_FAILED =
  "The cover could not be made this time, and this try does not count against the cap. The meditation keeps the cover it has. Tell the person in one plain sentence.";

async function linkedMeditationId(ctx: StudioToolContext): Promise<string | null> {
  const { data, error } = await ctx.supabase
    .from("chats")
    .select("meditation_id")
    .eq("id", ctx.chatId)
    .single();
  if (error || !data) throw new Error("This chat could not be found.");
  return data.meditation_id as string | null;
}

type WriteScriptReview = { withinTarget?: unknown; rewriteAsked?: unknown };

/**
 * Whether an earlier writeScript in this turn already asked for a rewrite,
 * for its length or its pacing. A turn gets one such rewrite in all (task
 * 41): each is a whole script streamed again, slow for the person and
 * counted against MAX_STEPS_PER_TURN. `messages` holds this turn's earlier
 * steps, so everything after the last user message is this turn (a
 * continuation adds no user message).
 */
function rewriteAsked(messages: ModelMessage[]): boolean {
  const lastUser = messages.findLastIndex((m) => m.role === "user");
  return messages.slice(lastUser + 1).some(
    (m) =>
      m.role === "tool" &&
      m.content.some((part) => {
        if (part.type !== "tool-result" || part.toolName !== "writeScript" || part.output.type !== "json") {
          return false;
        }
        const review = (part.output.value ?? {}) as WriteScriptReview;
        return review.rewriteAsked === true || review.withinTarget === false;
      }),
  );
}

/**
 * The makeCover calls this chat has made, from its tool results: whether
 * any exist, whether one was made in this turn, and how many failed.
 */
function coverAttempts(messages: ModelMessage[]) {
  const lastUser = messages.findLastIndex((m) => m.role === "user");
  let made = false;
  let thisTurn = false;
  let failures = 0;
  messages.forEach((m, i) => {
    if (m.role !== "tool") return;
    for (const part of m.content) {
      if (part.type !== "tool-result" || part.toolName !== "makeCover") continue;
      made = true;
      if (i > lastUser) thisTurn = true;
      if (part.output.type.startsWith("error")) failures += 1;
    }
  });
  return { made, thisTurn, failures };
}

/**
 * Whether a revision should ask the agent for a missing cover. Bounded so
 * it can never nag through a Gateway outage or cover old meditations
 * nobody asked about:
 * - only while the meditation has no cover and has spent no generation;
 * - never twice in one turn: not once makeCover has run in it;
 * - one retry after a failure: not once two have failed in this chat;
 * - never for a meditation that already has audio and whose chat never
 *   tried a cover, which predates covers (the person can still ask).
 */
export function asksForCover(
  meditation: { cover_path?: string | null; cover_generations?: number | null; audio_path?: string | null },
  messages: ModelMessage[],
): boolean {
  if (meditation.cover_path || (meditation.cover_generations ?? 0) > 0) return false;
  const attempts = coverAttempts(messages);
  if (attempts.thisTurn || attempts.failures >= 2) return false;
  if (meditation.audio_path && !attempts.made) return false;
  return true;
}

function reviewScript(script: string, durationMinutes: number, rewriteAsked: boolean) {
  const parsed = parseMeditationText(script);
  const segments = { speech: 0, pause: 0, silence: 0, sound: 0 };
  for (const segment of parsed) segments[segment.type] += 1;

  const malformedLines = findMalformedMarkers(script);
  const unknownSounds = parsed.flatMap((s) =>
    s.type === "sound" && !(s.file in SOUND_EFFECTS) ? [s.file] : [],
  );
  const { estimatedSeconds, targetSeconds, offBy, within } = checkLength(script, durationMinutes);
  const lengthOff = !within;
  const estimatedMinutes = Math.round(estimatedSeconds / 60);

  const issues: string[] = [];
  if (malformedLines.length > 0) {
    issues.push(
      `${malformedLines.length} malformed marker line(s) will be dropped or read aloud. ` +
        "Put each marker alone on its own line in the exact format.",
    );
  }
  if (unknownSounds.length > 0) {
    issues.push(`Unknown sound file(s): ${unknownSounds.join(", ")}. Use only the listed sounds.`);
  }
  // The generate route refuses a script outside these bounds (task 58), so
  // say so now, while the agent can still fix it, not at "Make audio".
  const renderable = checkRenderScript(script);
  if (!renderable.ok) {
    issues.push(`The audio cannot be made from this script: ${renderable.error} Write it again within that.`);
  }
  // One rewrite per turn, for length and pacing together: the first write
  // that misses on either asks for it (fixing both at once), and any later
  // write in the turn is accepted as written, its misses reported only as
  // information. A check that cannot be satisfied must not loop the agent.
  //
  // The narrator does not pause for "..." or commas, so a count written as
  // punctuation is rattled off.
  const pacing = findPacingIssues(script).slice(0, 6).map(pacingNote);
  const asksPacing = pacing.length > 0 && !rewriteAsked;
  const asksLength = lengthOff && !rewriteAsked;
  if (asksPacing) {
    issues.push(
      "Counts will be rattled off: the narrator does not pause for \"...\" or commas, only a PAUSE line makes silence. " +
        `Fix these and write it again, once: ${pacing.join(" ")}`,
    );
  }
  if (asksLength) {
    issues.push(
      `Runs ${estimatedMinutes} min, ${offBy < 0 ? "well short of" : "well over"} the ` +
        `${durationMinutes} min target. Adjust the SILENCE blocks and write it again, once.`,
    );
  }
  // A miss after the turn's rewrite is kept as written: the person hears its
  // real length instead of waiting through another rewrite.
  const notes: string[] = [];
  if (lengthOff && rewriteAsked) {
    notes.push(
      `Accepted at ${estimatedMinutes} min. Do not write it again for length; ` +
        `tell the person it runs about ${estimatedMinutes} minutes.`,
    );
  }
  if (pacing.length > 0 && rewriteAsked) {
    notes.push("Pacing accepted as written. Do not write it again for pacing.");
  }

  return {
    segments,
    droppedMarkers: malformedLines.length,
    malformedLines: malformedLines.slice(0, 5),
    unknownSounds,
    estimatedSeconds,
    targetSeconds,
    withinTarget: !lengthOff || rewriteAsked,
    issues,
    ...(pacing.length > 0 && { pacing }),
    // How a later write in this turn knows the turn's rewrite is spent.
    ...((asksLength || asksPacing) && { rewriteAsked: true }),
    ...(notes.length > 0 && { note: notes.join(" ") }),
  };
}

/**
 * Every tool is strict (strictInput): a provider that supports it can only
 * generate input that fits the schema, so an off-vocabulary tag or broken
 * JSON never reaches setDetails (ZEN-19; the first eval run lost most
 * Anthropic runs to those retries). The Zod schemas still validate, and their
 * errors are what a model without strict mode reads to retry.
 */
export const studioTools = {
  writeScript: tool({
    description:
      "Write the whole meditation script into the canvas. Use it for the first draft and for every revision; a revision is a full rewrite. Returns the parsed segment counts, malformed markers, pacing notes on counts and the estimated length against the target.",
    inputSchema: strictInput(writeScriptInput),
    strict: true,
    contextSchema: studioContextSchema,
    execute: async ({ durationMinutes, script }, { context: ctx, messages }) => {
      const review = reviewScript(script, durationMinutes, rewriteAsked(messages));
      let meditationId = await linkedMeditationId(ctx);
      let savedAs: "script" | "draft_script" = "script";
      // A revision of a meditation whose cover never landed (a failed
      // makeCover, or a turn that ran out of steps) asks for one now, within
      // asksForCover's bounds. The prompt alone did not get the agent to
      // retry on the next message.
      let coverMissing = false;

      if (!meditationId) {
        // The first script creates the meditation. Details come from
        // setDetails right after; until then it needs a title to exist.
        const { data, error } = await ctx.supabase
          .from("meditations")
          .insert({
            user_id: ctx.userId,
            title: "Untitled meditation",
            // No prompt: the request lives only in the chat, which is
            // owner-only even when the meditation goes public.
            script,
            status: "script_ready",
            is_public: false,
            settings: { duration: durationMinutes },
          })
          .select("id")
          .single();
        if (error || !data) throw new Error(`Saving the script failed: ${error?.message}`);
        meditationId = data.id as string;

        const { error: linkError } = await ctx.supabase
          .from("chats")
          .update({ meditation_id: meditationId, updated_at: new Date().toISOString() })
          .eq("id", ctx.chatId);
        if (linkError) throw new Error(`Linking the chat failed: ${linkError.message}`);
      } else {
        const [{ data: current, error }, { data: draft, error: draftError }] = await Promise.all([
          ctx.supabase
            .from("meditations")
            .select("audio_path, status, settings, cover_path, cover_generations")
            .eq("id", meditationId)
            .single(),
          ctx.supabase
            .from("meditation_drafts")
            .select("render_status")
            .eq("meditation_id", meditationId)
            .maybeSingle(),
        ]);
        if (error || !current) throw new Error("The meditation could not be found.");
        if (draftError) throw new Error(`Reading the draft failed: ${draftError.message}`);
        if (current.status === "processing_audio" || draft?.render_status === "processing") {
          throw new Error(
            "Audio is being made from the current script right now. Tell the person to wait until it finishes, then revise.",
          );
        }

        // Once audio exists, the script describes that audio. A revision goes
        // to meditation_drafts, which only the owner can read, until a new
        // render promotes it. A failed render's state carries over to the new
        // revision, so the free retry still applies.
        savedAs = current.audio_path ? "draft_script" : "script";
        coverMissing = asksForCover(current, messages);
        const now = new Date().toISOString();
        const { error: writeError } =
          savedAs === "draft_script"
            ? await ctx.supabase
                .from("meditation_drafts")
                .upsert(
                  { meditation_id: meditationId, script, updated_at: now },
                  { onConflict: "meditation_id" },
                )
            : await ctx.supabase
                .from("meditations")
                .update({
                  script,
                  settings: {
                    ...((current.settings as MeditationSettings | null) ?? {}),
                    duration: durationMinutes,
                  },
                  updated_at: now,
                })
                .eq("id", meditationId);
        if (writeError) throw new Error(`Saving the script failed: ${writeError.message}`);
      }

      return {
        meditationId,
        savedAs,
        ...review,
        ...(coverMissing && {
          cover: "This meditation has no cover yet. Once the script is settled in this message, call makeCover once.",
        }),
      };
    },
  }),

  setDetails: tool({
    description:
      "Set the meditation's title, a one- or two-sentence description, 2 to 5 tags from the vocabulary, its type and its target length in minutes. Call it after the first script, and again only when one of these should change.",
    inputSchema: strictInput(setDetailsInput),
    strict: true,
    contextSchema: studioContextSchema,
    execute: async ({ title, description, tags, type, durationMinutes }, { context: ctx }) => {
      const meditationId = await linkedMeditationId(ctx);
      if (!meditationId) throw new Error("There is no script yet. Call writeScript first.");

      const { data: current, error } = await ctx.supabase
        .from("meditations")
        .select("audio_path, settings")
        .eq("id", meditationId)
        .single();
      if (error || !current) throw new Error("The meditation could not be found.");

      // Type and length describe the current version. With audio, that is
      // the rendered file, so they wait for the next render.
      const settings = current.audio_path
        ? undefined
        : {
            ...((current.settings as MeditationSettings | null) ?? {}),
            type,
            duration: durationMinutes,
          };
      const uniqueTags = [...new Set(tags)];

      const now = new Date().toISOString();
      const { error: writeError } = await ctx.supabase
        .from("meditations")
        .update({ title, description, tags: uniqueTags, ...(settings && { settings }), updated_at: now })
        .eq("id", meditationId);
      if (writeError) throw new Error(`Saving the details failed: ${writeError.message}`);

      await ctx.supabase.from("chats").update({ title, updated_at: now }).eq("id", ctx.chatId);

      return { meditationId, title, tags: uniqueTags };
    },
  }),

  // The one tool that writes on the service role: only it writes covers and
  // the cap's counter (docs/superpowers/specs/2026-11-21-generated-cover-art-design.md).
  // Ownership is proved through the owner's own client first.
  makeCover: tool({
    description: `Make a new cover picture for the meditation from a subject you write. Call it once after the first script and its details, and again only when the person asks for a different cover. Each call replaces the cover; at most ${COVER_CAP} per meditation. Returns how many are left.`,
    inputSchema: strictInput(makeCoverInput),
    strict: true,
    contextSchema: studioContextSchema,
    execute: async ({ subject, style }, { context: ctx }) => {
      // Before anything is reserved: a photograph shows only adults.
      const minorWord = photographMinorWord(subject, style);
      if (minorWord) {
        throw new Error(
          `A photograph cover shows only adults, and this subject says "${minorWord}". Rewrite the subject with an adult named by age range and gender (for example "a woman in her forties"), or use style "illustration" if the meditation is for children. Nothing was used up.`,
        );
      }
      const meditationId = await linkedMeditationId(ctx);
      if (!meditationId) throw new Error("There is no script yet. Call writeScript first.");

      // Read through RLS and filtered to the caller: a public meditation is
      // readable by anyone, so readable alone would not prove it is theirs.
      const { data: owned, error } = await ctx.supabase
        .from("meditations")
        .select("id")
        .eq("id", meditationId)
        .eq("user_id", ctx.userId)
        .single();
      if (error || !owned) throw new Error("The meditation could not be found.");

      const service = createServiceClient();
      const { data: count, error: reserveError } = await service.rpc("reserve_cover_generation", {
        p_meditation: meditationId,
        p_daily_cap: isQuotaExempt(ctx.userId) ? NO_COVER_CAP : getDailyCoverLimit(),
      });
      // The owner's covers across every meditation in the last 24 hours.
      if (reserveError?.message?.trim() === "daily_cover_cap_reached") {
        throw new LimitReached(COVER_DAILY_CAP_REACHED);
      }
      if (reserveError) {
        console.error("[cover] reserve failed", reserveError.message);
        Sentry.captureException(new Error(`Cover reserve failed: ${reserveError.message}`), {
          tags: { area: "cover" },
        });
        throw new Error(COVER_FAILED);
      }
      if (count === null) {
        throw new LimitReached(
          `This meditation has had its ${COVER_CAP} covers, the most it can have. Tell the person in a sentence that the current cover stays.`,
        );
      }

      try {
        const image = await generateCover(subject, style);
        const { url } = await storeCover(meditationId, image);
        return { coverUrl: url, remaining: COVER_CAP - (count as number) };
      } catch (failure) {
        // Name and message only: an API error carries the request body,
        // and the subject describes a meditation that may be private.
        const { name, message } = failure instanceof Error ? failure : { name: "Error", message: String(failure) };
        console.error("[cover] generation failed", name, message);
        Sentry.captureException(failure, { tags: { area: "cover" } });
        const { error: releaseError } = await service.rpc("release_cover_generation", {
          p_meditation: meditationId,
        });
        if (releaseError) console.error("[cover] release failed", releaseError.message);
        throw new Error(COVER_FAILED);
      }
    },
    // The canvas reads the URL from the stored part; the model needs only
    // the count, and never a URL it might paste into the chat.
    toModelOutput: ({ output }) => ({
      type: "json" as const,
      value: { made: true, remaining: output.remaining },
    }),
  }),

  // Reads nothing and writes nothing: the files are static, under public/sounds/.
  previewSounds: tool({
    description:
      "Show a card with a play button for each named sound, so the person can hear them. Use it when they ask what the sounds are or sound like, or seem unsure which to pick. Not after every script.",
    inputSchema: strictInput(previewSoundsInput),
    strict: true,
    execute: async ({ sounds }) => ({
      sounds: [...new Set(sounds)].map(soundPreview),
    }),
  }),

  // Client-side: no execute. The chat renders it as the voice and make-audio
  // card (task 31), and audio only starts on the owner's click.
  offerAudio: tool({
    description:
      "Show the card where the person picks a voice and an ambient background, and makes the audio. Call it once the script is settled. It never starts audio by itself.",
    inputSchema: strictInput(offerAudioInput),
    strict: true,
    // What the card reports back when the owner acts on it. Task 31 owns the
    // card and may widen this; keep it small, since the model reads it.
    outputSchema: z.object({
      outcome: z.enum(["started", "dismissed"]),
      voice: z.string().optional(),
      ambience: z.enum(AMBIENCE_IDS).optional(),
    }),
  }),
};

/**
 * Model calls per turn. Enough for write → fix → details → cover → retry →
 * reply, one tool per step (studioProviderOptions); caps a runaway loop.
 */
export const MAX_STEPS_PER_TURN = 6;

function lastUserText(messages: ModelMessage[]): string | null {
  const last = messages.at(-1);
  if (last?.role !== "user") return null;
  return typeof last.content === "string"
    ? last.content
    : last.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("");
}

/**
 * For `streamText`'s `prepareStep` (task 43). After "Make the audio" the
 * first step can only offer the audio card, so the reply never rewrites the
 * script the person just accepted. The turn's last step may not call a tool,
 * so a turn that spends its budget on tools still ends with the line asking
 * for changes or the audio, not on a tool call.
 *
 * `narrowTools: false` keeps every tool on that first step and leaves it to
 * the prompt. Models that tie a thinking block to the `tools` list it was
 * made with (Sonnet 5.5, Haiku 5.5) reject or drop every earlier block when
 * the list shrinks; tool choice is not part of that check (task 47).
 */
export function prepareStudioStep(
  {
    stepNumber,
    messages,
  }: {
    stepNumber: number;
    messages: ModelMessage[];
  },
  { narrowTools = true }: { narrowTools?: boolean } = {},
) {
  if (narrowTools && stepNumber === 0 && lastUserText(messages)?.trim() === MAKE_AUDIO_REPLY) {
    return { activeTools: ["offerAudio" as const] };
  }
  if (stepNumber >= MAX_STEPS_PER_TURN - 1) return { toolChoice: "none" as const };
  return undefined;
}

export type StudioUITools = InferUITools<typeof studioTools>;

export type StudioUIMessage = UIMessage<unknown, UIDataTypes, StudioUITools>;
