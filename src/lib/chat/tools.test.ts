import { describe, it, expect, beforeEach, vi } from "vitest";
import { asSchema, type ModelMessage } from "ai";
import { z } from "zod";
import { COVER_STYLE_RULES } from "@/lib/cover/subject";
import { TAGS } from "@/lib/meditation/tags";
// makeCover's collaborators: the image model, the store and the service
// role's reserve/release. Every other tool touches none of them.
const cover = vi.hoisted(() => ({
  reserved: 1 as number | null,
  reserveError: null as { message: string } | null,
  rpcs: [] as { name: string; args: Record<string, unknown> }[],
  generate: vi.fn(),
  store: vi.fn(),
}));
vi.mock("@/lib/cover/generate", () => ({ generateCover: cover.generate }));
vi.mock("@/lib/cover/store", () => ({ storeCover: cover.store }));
vi.mock("@/lib/supabase/service-role", () => ({
  createClient: () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      cover.rpcs.push({ name, args });
      if (name === "reserve_cover_generation") return { data: cover.reserved, error: cover.reserveError };
      return { data: null, error: null };
    },
  }),
}));

import {
  asksForCover,
  makeCoverInput,
  offerAudioInput,
  lengthToleranceSeconds,
  MAX_STEPS_PER_TURN,
  prepareStudioStep,
  studioTools,
  previewSoundsInput,
  setDetailsInput,
  writeScriptInput,
  type StudioToolContext,
} from "./tools";
import { isLimitReached } from "./stream-errors";

/** The JSON Schema a tool sends the model. */
function wire(tool: { inputSchema: unknown }) {
  return asSchema(tool.inputSchema as Parameters<typeof asSchema>[0]).jsonSchema;
}

/** How the SDK checks a tool call's input before execute. */
async function validate(tool: { inputSchema: unknown }, value: unknown) {
  const schema = asSchema(tool.inputSchema as Parameters<typeof asSchema>[0]);
  return schema.validate!(value);
}

type Row = Record<string, unknown>;
type Write = { table: string; op: "insert" | "update" | "upsert"; values: Row };

/**
 * Just enough of the Supabase query builder for the tools: select().eq().single()
 * or .maybeSingle(), insert().select().single(), update().eq() and upsert().
 * Writes are recorded, not applied.
 */
function fakeSupabase(tables: { chats: Row; meditations?: Row; meditation_drafts?: Row }) {
  const writes: Write[] = [];
  const from = (table: string) => {
    // A filter on a field the row has must match it; others are ignored.
    const filters: [string, unknown][] = [];
    const row = () => {
      const found = tables[table as keyof typeof tables];
      return found && filters.every(([column, value]) => !(column in found) || found[column] === value)
        ? found
        : undefined;
    };
    const chain = {
      select: () => chain,
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return chain;
      },
      single: async () => ({ data: row() ?? null, error: row() ? null : { message: "none" } }),
      maybeSingle: async () => ({ data: row() ?? null, error: null }),
      upsert: async (values: Row) => {
        writes.push({ table, op: "upsert", values });
        return { error: null };
      },
      insert: (values: Row) => {
        writes.push({ table, op: "insert", values });
        return {
          select: () => ({ single: async () => ({ data: { id: "med-new" }, error: null }) }),
        };
      },
      update: (values: Row) => {
        writes.push({ table, op: "update", values });
        return { eq: async () => ({ error: null }) };
      },
    };
    return chain;
  };
  return { client: { from } as unknown as StudioToolContext["supabase"], writes };
}

function context(supabase: StudioToolContext["supabase"]): StudioToolContext {
  return { supabase, userId: "user-1", chatId: "chat-1" };
}

async function run<T>(
  name: "writeScript" | "setDetails" | "makeCover",
  input: T,
  ctx: StudioToolContext,
  messages: ModelMessage[] = [],
) {
  const execute = studioTools[name].execute as unknown as (
    input: T,
    options: { toolCallId: string; messages: ModelMessage[]; context: StudioToolContext },
  ) => Promise<Record<string, unknown>>;
  return execute(input, { toolCallId: "call-1", messages, context: ctx });
}

/** A turn so far: the user's message, then each earlier writeScript and its result. */
function turn(...results: Record<string, unknown>[]): ModelMessage[] {
  return [
    { role: "user", content: "Make it 20 minutes" },
    ...results.flatMap((value, i): ModelMessage[] => [
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: `w${i}`, toolName: "writeScript", input: {} }],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: `w${i}`,
            toolName: "writeScript",
            output: { type: "json", value: value as never },
          },
        ],
      },
    ]),
  ];
}

// 10 minutes: ~30 words of speech, 30s of pauses, 9 min of silence, two 7s bells.
const GOOD_SCRIPT = [
  "*[SOUND: bell-tibetan.mp3]*",
  "Welcome. Let the day fall away from your shoulders as you settle in and breathe slowly, softly, and without hurry.",
  "*[PAUSE: 15 seconds]*",
  "*[SILENCE: 9 minutes]*",
  "*[PAUSE: 15 seconds]*",
  "Gently return, and open your eyes when you are ready.",
  "*[SOUND: bell-tibetan.mp3]*",
].join("\n\n");

describe("writeScript", () => {
  let db: ReturnType<typeof fakeSupabase>;

  beforeEach(() => {
    db = fakeSupabase({ chats: { meditation_id: null } });
  });

  it("creates the meditation on the first call and links the chat", async () => {
    const result = await run("writeScript", { durationMinutes: 10, script: GOOD_SCRIPT }, context(db.client));

    expect(db.writes[0]).toMatchObject({
      table: "meditations",
      op: "insert",
      values: {
        user_id: "user-1",
        script: GOOD_SCRIPT,
        status: "script_ready",
        is_public: false,
      },
    });
    // The request stays in the owner-only chat, never on the meditation row.
    expect(db.writes[0].values).not.toHaveProperty("prompt");
    expect(db.writes[1]).toMatchObject({ table: "chats", op: "update", values: { meditation_id: "med-new" } });
    expect(result).toMatchObject({
      meditationId: "med-new",
      savedAs: "script",
      droppedMarkers: 0,
      targetSeconds: 600,
      segments: { speech: 2, pause: 2, silence: 1, sound: 2 },
      withinTarget: true,
    });
  });

  it("overwrites script while there is no audio yet", async () => {
    db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { audio_path: null, status: "script_ready", settings: { type: "guided", duration: 10 } },
    });
    const result = await run("writeScript", { durationMinutes: 10, script: GOOD_SCRIPT }, context(db.client));

    expect(result.savedAs).toBe("script");
    expect(db.writes).toHaveLength(1);
    expect(db.writes[0].values).toMatchObject({
      script: GOOD_SCRIPT,
      settings: { type: "guided", duration: 10 },
    });
    expect(db.writes[0].table).toBe("meditations");
  });

  it("asks for a cover on a revision of a meditation that has none", async () => {
    db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { audio_path: null, status: "script_ready", settings: {}, cover_path: null },
    });
    const result = await run("writeScript", { durationMinutes: 10, script: GOOD_SCRIPT }, context(db.client));
    expect(result.cover).toMatch(/no cover yet.*call makeCover once/);
  });

  it("says nothing about the cover once there is one, or on the first script", async () => {
    db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { audio_path: null, status: "script_ready", settings: {}, cover_path: "med-1/a.webp" },
    });
    const revised = await run("writeScript", { durationMinutes: 10, script: GOOD_SCRIPT }, context(db.client));
    expect(revised).not.toHaveProperty("cover");

    // The first script: the cover comes after setDetails, by the prompt.
    const first = await run(
      "writeScript",
      { durationMinutes: 10, script: GOOD_SCRIPT },
      context(fakeSupabase({ chats: { meditation_id: null } }).client),
    );
    expect(first).not.toHaveProperty("cover");
  });

  it("writes a revision to the owner-only drafts table once there is audio, leaving the meditation alone", async () => {
    db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { audio_path: "user-1/med-1.mp3", status: "completed", settings: { duration: 10 } },
    });
    const result = await run("writeScript", { durationMinutes: 10, script: GOOD_SCRIPT }, context(db.client));

    expect(result.savedAs).toBe("draft_script");
    // One write, and not to meditations: anon can read that row.
    expect(db.writes).toEqual([
      {
        table: "meditation_drafts",
        op: "upsert",
        values: { meditation_id: "med-1", script: GOOD_SCRIPT, updated_at: expect.any(String) },
      },
    ]);
  });

  it("refuses while audio is rendering", async () => {
    db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { audio_path: null, status: "processing_audio", settings: {} },
    });
    await expect(
      run("writeScript", { durationMinutes: 10, script: GOOD_SCRIPT }, context(db.client)),
    ).rejects.toThrow(/Audio is being made/);
    expect(db.writes).toHaveLength(0);
  });

  it("refuses while a revision is rendering, though the meditation stays completed", async () => {
    db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { audio_path: "u/med-1/a.mp3", status: "completed", settings: {} },
      meditation_drafts: { script: "The revision being rendered.", render_status: "processing" },
    });
    await expect(
      run("writeScript", { durationMinutes: 10, script: GOOD_SCRIPT }, context(db.client)),
    ).rejects.toThrow(/Audio is being made/);
    expect(db.writes).toHaveLength(0);
  });

  it("reports malformed markers", async () => {
    const script = GOOD_SCRIPT.replace("*[PAUSE: 15 seconds]*", "*[PAUSE: fifteen seconds]*");
    const result = await run("writeScript", { durationMinutes: 10, script }, context(db.client));

    expect(result.droppedMarkers).toBeGreaterThan(0);
    expect(result.malformedLines).toEqual(["*[PAUSE: fifteen seconds]*"]);
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringMatching(/malformed/)]));
  });

  it("flags a script well short of its target", async () => {
    const result = await run("writeScript", { durationMinutes: 20, script: GOOD_SCRIPT }, context(db.client));
    expect(result.withinTarget).toBe(false);
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringMatching(/short of/)]));
  });

  it("accepts 2 minutes or 15% either side of the target, whichever is larger", () => {
    expect(lengthToleranceSeconds(5 * 60)).toBe(120);
    expect(lengthToleranceSeconds(10 * 60)).toBe(120);
    expect(lengthToleranceSeconds(20 * 60)).toBe(180);
    expect(lengthToleranceSeconds(60 * 60)).toBe(540);
  });

  it("accepts a draft a little off the target as is", async () => {
    // GOOD_SCRIPT runs about 10 min: 2 min long for an 8 min target.
    const result = await run("writeScript", { durationMinutes: 8, script: GOOD_SCRIPT }, context(db.client));
    expect(result.withinTarget).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it("asks for one length rewrite per turn, then accepts the next draft as written", async () => {
    const first = await run("writeScript", { durationMinutes: 20, script: GOOD_SCRIPT }, context(db.client));
    expect(first.withinTarget).toBe(false);

    const second = await run(
      "writeScript",
      { durationMinutes: 20, script: GOOD_SCRIPT },
      context(db.client),
      turn(first),
    );
    expect(second.withinTarget).toBe(true);
    expect(second.issues).toEqual([]);
    expect(second.note).toMatch(/^Accepted at 10 min/);

    const third = await run(
      "writeScript",
      { durationMinutes: 20, script: GOOD_SCRIPT },
      context(db.client),
      turn(first, second),
    );
    expect(third.issues).toEqual([]);
  });

  it("starts the count again with each new message", async () => {
    const earlier = await run("writeScript", { durationMinutes: 20, script: GOOD_SCRIPT }, context(db.client));
    const messages: ModelMessage[] = [...turn(earlier), { role: "user", content: "Try again" }];
    const result = await run("writeScript", { durationMinutes: 20, script: GOOD_SCRIPT }, context(db.client), messages);
    expect(result.withinTarget).toBe(false);
  });

  it("still reports malformed markers after the length rewrite", async () => {
    const first = await run("writeScript", { durationMinutes: 20, script: GOOD_SCRIPT }, context(db.client));
    const script = GOOD_SCRIPT.replace("*[PAUSE: 15 seconds]*", "*[PAUSE: fifteen seconds]*");
    const result = await run("writeScript", { durationMinutes: 20, script }, context(db.client), turn(first));
    expect(result.issues).toEqual([expect.stringMatching(/malformed/)]);
  });

  it("asks for a rewrite when the audio could not be made from the script", async () => {
    const script = GOOD_SCRIPT.replace("*[PAUSE: 15 seconds]*", "*[SILENCE: 45 minutes]*");
    const result = await run("writeScript", { durationMinutes: 60, script }, context(db.client));
    expect(result.issues).toEqual(expect.arrayContaining([expect.stringMatching(/silence can be at most/i)]));
  });

  // GOOD_SCRIPT with a countdown and a breath count written the old way.
  const UNPACED = GOOD_SCRIPT.replace(
    "*[SILENCE: 9 minutes]*",
    "Let's count down together.\n\nten... nine... eight.\n\n*[PAUSE: 5 seconds]*\n\nBreathe in for a count of four.\n\nAnd out.\n\n*[SILENCE: 9 minutes]*",
  );

  it("asks once per turn for counts written as punctuation to get their own pauses", async () => {
    const first = await run("writeScript", { durationMinutes: 10, script: UNPACED }, context(db.client));
    expect(first.withinTarget).toBe(true);
    expect(first.rewriteAsked).toBe(true);
    expect(first.pacing).toEqual([
      expect.stringMatching(/^line 9 "ten\.\.\. nine\.\.\. eight\.": .*own line with its own PAUSE after it/),
      expect.stringMatching(/^line 13 "Breathe in for a count of four\.": .*Follow it with \*\[PAUSE: 4 seconds\]\*/),
    ]);
    expect(first.issues).toEqual([expect.stringMatching(/^Counts will be rattled off: .*write it again, once: line 9/)]);

    // A rewrite that misses again is accepted, its notes kept as information.
    const second = await run("writeScript", { durationMinutes: 10, script: UNPACED }, context(db.client), turn(first));
    expect(second.issues).toEqual([]);
    expect(second.pacing).toHaveLength(2);
    expect(second.note).toBe("Pacing accepted as written. Do not write it again for pacing.");
    expect(second).not.toHaveProperty("rewriteAsked");
  });

  it("asks for length and pacing together in one rewrite when a draft misses both", async () => {
    const first = await run("writeScript", { durationMinutes: 20, script: UNPACED }, context(db.client));
    expect(first.issues).toEqual([
      expect.stringMatching(/^Counts will be rattled off/),
      expect.stringMatching(/well short of the 20 min target/),
    ]);
  });

  it("asks for no length rewrite after a pacing rewrite in the same turn", async () => {
    const first = await run("writeScript", { durationMinutes: 10, script: UNPACED }, context(db.client));
    expect(first.issues).toEqual([expect.stringMatching(/^Counts will be rattled off/)]);

    // The rewrite fixes the counts but now runs well short: reported, not sent back.
    const second = await run("writeScript", { durationMinutes: 20, script: GOOD_SCRIPT }, context(db.client), turn(first));
    expect(second.issues).toEqual([]);
    expect(second.withinTarget).toBe(true);
    expect(second.note).toMatch(/^Accepted at 10 min/);
  });

  it("asks for no pacing rewrite after a length rewrite in the same turn", async () => {
    const first = await run("writeScript", { durationMinutes: 20, script: GOOD_SCRIPT }, context(db.client));
    expect(first.issues).toEqual([expect.stringMatching(/well short of/)]);

    // The rewrite brings in an unpaced count: reported, not sent back.
    const second = await run("writeScript", { durationMinutes: 10, script: UNPACED }, context(db.client), turn(first));
    expect(second.issues).toEqual([]);
    expect(second.pacing).toHaveLength(2);
    expect(second.note).toMatch(/Pacing accepted as written/);
  });

  it("has no pacing notes for a script without counts", async () => {
    const result = await run("writeScript", { durationMinutes: 10, script: GOOD_SCRIPT }, context(db.client));
    expect(result).not.toHaveProperty("pacing");
  });

  it("flags sounds outside the catalog", async () => {
    const script = GOOD_SCRIPT.replace("bell-tibetan.mp3", "rain.mp3");
    const result = await run("writeScript", { durationMinutes: 10, script }, context(db.client));
    expect(result.unknownSounds).toEqual(["rain.mp3"]);
  });

  it("requires a target length and a non-empty script", () => {
    expect(writeScriptInput.safeParse({ script: GOOD_SCRIPT }).success).toBe(false);
    expect(writeScriptInput.safeParse({ durationMinutes: 10, script: "" }).success).toBe(false);
  });
});

describe("setDetails", () => {
  const details = {
    title: "Unwind",
    description: "Ten quiet minutes to let a hard day go.",
    tags: ["stress-relief", "rough-day"],
    type: "guided",
    durationMinutes: 10,
  };

  it("rejects a tag outside the vocabulary", () => {
    const result = setDetailsInput.safeParse({ ...details, tags: ["stress-relief", "python"] });
    expect(result.success).toBe(false);
  });

  it("takes 2 to 5 tags", () => {
    expect(setDetailsInput.safeParse({ ...details, tags: ["sleep"] }).success).toBe(false);
    expect(
      setDetailsInput.safeParse({
        ...details,
        tags: ["sleep", "bedtime", "breathwork", "body-scan", "grounding", "mantra"],
      }).success,
    ).toBe(false);
    expect(setDetailsInput.safeParse(details).success).toBe(true);
  });

  it("splits tags sent as one comma-separated string", () => {
    const result = setDetailsInput.safeParse({
      ...details,
      tags: "breathwork, inner-peace,breathwork,",
    });
    expect(result.success && result.data.tags).toEqual(["breathwork", "inner-peace"]);
    expect(setDetailsInput.safeParse({ ...details, tags: "breathwork,python" }).success).toBe(false);
    expect(setDetailsInput.safeParse({ ...details, tags: "breathwork" }).success).toBe(false);
  });

  it("still advertises tags as an array of the vocabulary", () => {
    const schema = z.toJSONSchema(setDetailsInput, { io: "input" }) as unknown as {
      properties: { tags: { type: string; items: { enum: string[] } } };
    };
    expect(schema.properties.tags.type).toBe("array");
    expect(schema.properties.tags.items.enum).toContain("breathwork");
  });

  it("is the schema the tool validates with, and the tool is strict", async () => {
    expect(studioTools.setDetails.strict).toBe(true);
    const valid = await validate(studioTools.setDetails, details);
    expect(valid).toEqual({ success: true, value: details });
  });

  it("offers the model exactly the tag vocabulary as an enum", async () => {
    const schema = (await wire(studioTools.setDetails)) as {
      properties: { tags: { type: string; items: { type: string; enum: string[] } } };
    };
    expect(schema.properties.tags.type).toBe("array");
    expect(schema.properties.tags.items).toEqual({ type: "string", enum: [...TAGS] });
  });

  it("rejects calm, or any other tag outside the vocabulary, with a message naming the vocabulary", async () => {
    for (const tag of ["calm", "relaxation", "Sleep", ""]) {
      const result = await validate(studioTools.setDetails, { ...details, tags: ["sleep", tag] });
      expect(result.success, tag).toBe(false);
      // What the model reads to retry: the field and the allowed values.
      const message = result.success ? "" : String(result.error);
      expect(message).toContain("tags");
      expect(message).toContain("bedtime");
    }
    expect(setDetailsInput.safeParse({ ...details, tags: "sleep,calm" }).success).toBe(false);
  });

  it("writes title, description, tags and settings, and names the chat", async () => {
    const db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { audio_path: null, settings: { duration: 10, voice: "v1" } },
    });
    await run("setDetails", details, context(db.client));

    expect(db.writes[0]).toMatchObject({
      table: "meditations",
      values: {
        title: "Unwind",
        description: details.description,
        tags: ["stress-relief", "rough-day"],
        settings: { type: "guided", duration: 10, voice: "v1" },
      },
    });
    expect(db.writes[1]).toMatchObject({ table: "chats", values: { title: "Unwind" } });
  });

  it("leaves settings alone once audio exists", async () => {
    const db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { audio_path: "user-1/med-1.mp3", settings: { duration: 10 } },
    });
    await run("setDetails", { ...details, durationMinutes: 20 }, context(db.client));
    expect(db.writes[0].values).not.toHaveProperty("settings");
  });

  it("asks for a script first when the chat has none", async () => {
    const db = fakeSupabase({ chats: { meditation_id: null } });
    await expect(run("setDetails", details, context(db.client))).rejects.toThrow(/writeScript first/);
  });
});

describe("asksForCover", () => {
  const user = (text: string): ModelMessage => ({ role: "user", content: text });
  const cover = (id: string, failed: boolean): ModelMessage[] => [
    { role: "assistant", content: [{ type: "tool-call", toolCallId: id, toolName: "makeCover", input: {} }] },
    {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId: id,
          toolName: "makeCover",
          output: failed
            ? { type: "error-text", value: "The cover could not be made this time." }
            : { type: "json", value: { made: true, remaining: 2 } },
        },
      ],
    },
  ];
  const fresh = { cover_path: null, cover_generations: 0, audio_path: null };

  it("asks when a meditation never got its cover (a turn that ran out of steps)", () => {
    expect(asksForCover(fresh, [user("calm"), user("shorter")])).toBe(true);
  });

  it("does not ask once there is a cover or a generation has been spent", () => {
    expect(asksForCover({ ...fresh, cover_path: "m/a.webp" }, [user("x")])).toBe(false);
    // A leaked count with no cover must not make every revision call a refused makeCover.
    expect(asksForCover({ ...fresh, cover_generations: 3 }, [user("x")])).toBe(false);
  });

  it("retries once on a later message after a failure, and never twice in one turn", () => {
    const failedEarlier = [user("calm"), ...cover("c1", true), user("shorter")];
    expect(asksForCover(fresh, failedEarlier)).toBe(true);
    // makeCover already ran (and failed) in this turn: a fix-up writeScript does not ask again.
    expect(asksForCover(fresh, [...failedEarlier, ...cover("c2", true)])).toBe(false);
  });

  it("stops after two failures in the chat, so an outage is not retried on every revision", () => {
    const twice = [user("calm"), ...cover("c1", true), user("shorter"), ...cover("c2", true), user("warmer")];
    expect(asksForCover(fresh, twice)).toBe(false);
  });

  it("never covers a meditation with audio from before covers, whose chat never tried one", () => {
    const old = { ...fresh, audio_path: "u/m/a.mp3" };
    expect(asksForCover(old, [user("make it warmer")])).toBe(false);
    // One made since covers, whose attempt failed, still gets its one retry.
    expect(asksForCover(old, [user("calm"), ...cover("c1", true), user("warmer")])).toBe(true);
  });
});

describe("makeCover", () => {
  // As the SDK hands it to execute: parsed, so the style's default is filled in.
  const subject = makeCoverInput.parse({ subject: "A misty pine forest at dawn, light through the trees." });
  const owned = () =>
    fakeSupabase({ chats: { meditation_id: "med-1" }, meditations: { id: "med-1", user_id: "user-1" } });

  beforeEach(() => {
    cover.reserved = 1;
    cover.reserveError = null;
    cover.rpcs = [];
    cover.generate.mockReset().mockResolvedValue({ bytes: new Uint8Array([1]), mediaType: "image/png" });
    cover.store.mockReset().mockResolvedValue({ path: "med-1/a.webp", url: "https://x/med-1/a.webp" });
  });

  it("takes a subject of 3 to 300 characters", () => {
    expect(studioTools.makeCover.strict).toBe(true);
    expect(makeCoverInput.safeParse({ subject: "ok" }).success).toBe(false);
    expect(makeCoverInput.safeParse({ subject: "a".repeat(301) }).success).toBe(false);
    expect(makeCoverInput.safeParse(subject).success).toBe(true);
  });

  it("draws a photograph unless the agent asks for an illustration, and takes no other style", () => {
    expect(makeCoverInput.parse({ subject: "A still lake." }).style).toBe("photograph");
    expect(makeCoverInput.parse({ subject: "A small dragon asleep.", style: "illustration" }).style).toBe(
      "illustration",
    );
    expect(makeCoverInput.safeParse({ subject: "A still lake.", style: "watercolour" }).success).toBe(false);
    // The agent is told when to pick which in the shared words the prompt uses.
    expect(makeCoverInput.shape.style.description).toBe(`How it is drawn. ${COVER_STYLE_RULES}`);
  });

  it("passes the style through to the image", async () => {
    const drawn = makeCoverInput.parse({ subject: "A small dragon asleep on a cloud.", style: "illustration" });
    await run("makeCover", drawn, context(owned().client));
    expect(cover.generate).toHaveBeenCalledWith(drawn.subject, "illustration");
  });

  it("refuses a photograph of a minor before reserving, and tells the agent how to fix it", async () => {
    const girl = makeCoverInput.parse({ subject: "A girl mid-pirouette on a stage.", style: "photograph" });
    await expect(run("makeCover", girl, context(owned().client))).rejects.toThrow(
      /shows only adults.*says "girl".*Rewrite the subject with an adult.*style "illustration"/,
    );
    // The default style is a photograph, so it is refused too.
    await expect(
      run("makeCover", makeCoverInput.parse({ subject: "A young dancer in the wings." }), context(owned().client)),
    ).rejects.toThrow(/says "young"/);
    expect(cover.rpcs).toEqual([]);
    expect(cover.generate).not.toHaveBeenCalled();
  });

  it("allows a girl in an illustration", async () => {
    const drawn = makeCoverInput.parse({ subject: "A girl hugging a sleepy dragon.", style: "illustration" });
    await run("makeCover", drawn, context(owned().client));
    expect(cover.rpcs.map((r) => r.name)).toEqual(["reserve_cover_generation"]);
    expect(cover.generate).toHaveBeenCalledWith(drawn.subject, "illustration");
  });

  it("allows an adult in a photograph", async () => {
    const adult = makeCoverInput.parse({ subject: "A woman in her forties at the start line, seen from behind." });
    await run("makeCover", adult, context(owned().client));
    expect(cover.generate).toHaveBeenCalledWith(adult.subject, "photograph");
  });

  it("asks for a script first when the chat has none, and reserves nothing", async () => {
    const db = fakeSupabase({ chats: { meditation_id: null } });
    await expect(run("makeCover", subject, context(db.client))).rejects.toThrow(/writeScript first/);
    expect(cover.rpcs).toEqual([]);
    expect(cover.generate).not.toHaveBeenCalled();
  });

  it("refuses a meditation the caller does not own", async () => {
    const db = fakeSupabase({
      chats: { meditation_id: "med-1" },
      meditations: { id: "med-1", user_id: "someone-else" },
    });
    await expect(run("makeCover", subject, context(db.client))).rejects.toThrow(/could not be found/);
    expect(cover.rpcs).toEqual([]);
  });

  it("makes, stores and returns the cover with what is left of the cap", async () => {
    cover.reserved = 1;
    const result = await run("makeCover", subject, context(owned().client));

    expect(cover.rpcs).toEqual([
      { name: "reserve_cover_generation", args: { p_meditation: "med-1", p_daily_cap: 10 } },
    ]);
    expect(cover.generate).toHaveBeenCalledWith(subject.subject, "photograph");
    expect(cover.store).toHaveBeenCalledWith("med-1", { bytes: new Uint8Array([1]), mediaType: "image/png" });
    expect(result).toEqual({ coverUrl: "https://x/med-1/a.webp", remaining: 2 });
  });

  it("says 0 remaining on the third", async () => {
    cover.reserved = 3;
    expect(await run("makeCover", subject, context(owned().client))).toMatchObject({ remaining: 0 });
  });

  it("refuses past the cap without generating", async () => {
    cover.reserved = null;
    const refusal = await run("makeCover", subject, context(owned().client)).catch((e: unknown) => e);
    expect((refusal as Error).message).toMatch(/had its 3 covers/);
    // A cap reached, not a failure: the chat does not report it.
    expect(isLimitReached(refusal)).toBe(true);
    expect(cover.generate).not.toHaveBeenCalled();
  });

  it("refuses at the daily cap in a sentence of its own, without generating or releasing", async () => {
    cover.reserveError = { message: "daily_cover_cap_reached" };
    const refusal = await run("makeCover", subject, context(owned().client)).catch((e: Error) => e);
    expect((refusal as Error).message).toMatch(/made today's covers.*keeps the cover it has for now.*one plain sentence/);
    // Not the per-meditation refusal, and not a failure.
    expect((refusal as Error).message).not.toMatch(/had its 3 covers|could not be made/);
    expect(isLimitReached(refusal)).toBe(true);
    expect(cover.rpcs.map((r) => r.name)).toEqual(["reserve_cover_generation"]);
    expect(cover.generate).not.toHaveBeenCalled();
  });

  it("passes PER_USER_DAILY_COVER_LIMIT as the daily cap", async () => {
    process.env.PER_USER_DAILY_COVER_LIMIT = "4";
    try {
      await run("makeCover", subject, context(owned().client));
    } finally {
      delete process.env.PER_USER_DAILY_COVER_LIMIT;
    }
    expect(cover.rpcs[0].args).toEqual({ p_meditation: "med-1", p_daily_cap: 4 });
  });

  it("gives a QUOTA_EXEMPT_USER_IDS account a daily cap the RPC never reaches", async () => {
    const userId = context(owned().client).userId;
    process.env.QUOTA_EXEMPT_USER_IDS = `someone, ${userId}`;
    try {
      await run("makeCover", subject, context(owned().client));
    } finally {
      delete process.env.QUOTA_EXEMPT_USER_IDS;
    }
    expect(cover.rpcs[0].args).toEqual({ p_meditation: "med-1", p_daily_cap: 2147483647 });
  });

  it("gives the generation back when the image model fails", async () => {
    cover.generate.mockRejectedValue(new Error("rate limited"));
    const failure = await run("makeCover", subject, context(owned().client)).catch((e: unknown) => e);
    expect((failure as Error).message).toMatch(/could not be made this time/);
    // A real failure: still reported.
    expect(isLimitReached(failure)).toBe(false);
    expect(cover.rpcs.map((r) => r.name)).toEqual(["reserve_cover_generation", "release_cover_generation"]);
    expect(cover.rpcs[1].args).toEqual({ p_meditation: "med-1" });
    expect(cover.store).not.toHaveBeenCalled();
  });

  it("gives the generation back when storing fails", async () => {
    cover.store.mockRejectedValue(new Error("upload failed"));
    await expect(run("makeCover", subject, context(owned().client))).rejects.toThrow(
      /could not be made this time/,
    );
    expect(cover.rpcs.map((r) => r.name)).toEqual(["reserve_cover_generation", "release_cover_generation"]);
  });

  it("fails plainly when the reserve itself errors, releasing nothing", async () => {
    cover.reserveError = { message: "boom" };
    await expect(run("makeCover", subject, context(owned().client))).rejects.toThrow(/could not be made/);
    expect(cover.rpcs.map((r) => r.name)).toEqual(["reserve_cover_generation"]);
    expect(cover.generate).not.toHaveBeenCalled();
  });

  it("tells the model what is left, not the URL", async () => {
    const toModelOutput = studioTools.makeCover.toModelOutput!;
    const output = await toModelOutput({
      toolCallId: "c1",
      input: subject,
      output: { coverUrl: "https://x/med-1/a.webp", remaining: 2 },
    });
    expect(JSON.stringify(output)).not.toContain("https://");
    expect(output).toEqual({ type: "json", value: { made: true, remaining: 2 } });
  });
});

describe("offerAudio", () => {
  it("is client-side: it has no execute", () => {
    expect(studioTools.offerAudio.execute).toBeUndefined();
  });

  it("takes an optional ambient bed to preselect, never None or an unknown one", () => {
    // A strict call sends null for "no bed"; a saved chat from before strict mode omits it.
    expect(offerAudioInput.safeParse({ ambience: null }).success).toBe(true);
    expect(offerAudioInput.safeParse({}).success).toBe(true);
    expect(offerAudioInput.safeParse({ ambience: "rain" }).success).toBe(true);
    expect(offerAudioInput.safeParse({ ambience: "none" }).success).toBe(false);
    expect(offerAudioInput.safeParse({ ambience: "whale-song" }).success).toBe(false);
  });
});

describe("previewSounds", () => {
  const execute = studioTools.previewSounds.execute as unknown as (
    input: { sounds: string[] },
    options: { toolCallId: string; messages: [] },
  ) => Promise<{ sounds: { name: string; label: string; url: string; seconds: number }[] }>;

  it("returns each sound's label, URL and length, once each", async () => {
    const result = await execute(
      { sounds: ["bell-tibetan.mp3", "gong-deep.mp3", "bell-tibetan.mp3"] },
      { toolCallId: "call-1", messages: [] },
    );
    expect(result.sounds).toEqual([
      { name: "bell-tibetan.mp3", label: "Tibetan bell", url: "/sounds/bell-tibetan.mp3", seconds: 7 },
      { name: "gong-deep.mp3", label: "Deep gong", url: "/sounds/gong-deep.mp3", seconds: 12 },
    ]);
  });

  it("accepts only catalog sounds, and at least one", () => {
    expect(previewSoundsInput.safeParse({ sounds: ["rain.mp3"] }).success).toBe(false);
    expect(previewSoundsInput.safeParse({ sounds: [] }).success).toBe(false);
    expect(previewSoundsInput.safeParse({ sounds: ["chime-soft.mp3"] }).success).toBe(true);
  });
});

describe("prepareStudioStep", () => {
  const draftTurn: ModelMessage[] = [{ role: "user", content: "10 minutes to unwind" }];

  it("leaves every tool open on the turn's early steps", () => {
    expect(prepareStudioStep({ stepNumber: 0, messages: draftTurn })).toBeUndefined();
    expect(prepareStudioStep({ stepNumber: MAX_STEPS_PER_TURN - 2, messages: draftTurn })).toBeUndefined();
  });

  it("keeps the last step for the closing line", () => {
    expect(prepareStudioStep({ stepNumber: MAX_STEPS_PER_TURN - 1, messages: draftTurn })).toEqual({
      toolChoice: "none",
    });
  });

  it("lets the first step after \"Make the audio\" only offer the audio card", () => {
    const asString: ModelMessage[] = [{ role: "user", content: "Make the audio" }];
    const asParts: ModelMessage[] = [{ role: "user", content: [{ type: "text", text: "Make the audio" }] }];
    for (const messages of [asString, asParts]) {
      expect(prepareStudioStep({ stepNumber: 0, messages })).toEqual({ activeTools: ["offerAudio"] });
    }
  });

  it("keeps every tool after \"Make the audio\" when narrowing is off", () => {
    const messages: ModelMessage[] = [{ role: "user", content: "Make the audio" }];
    expect(prepareStudioStep({ stepNumber: 0, messages }, { narrowTools: false })).toBeUndefined();
    expect(
      prepareStudioStep({ stepNumber: MAX_STEPS_PER_TURN - 1, messages }, { narrowTools: false }),
    ).toEqual({ toolChoice: "none" });
  });

  it("frees the tools again once the card is answered, and for any other message", () => {
    // The continuation after the card ends on its tool result, not the request.
    const continued: ModelMessage[] = [
      { role: "user", content: "Make the audio" },
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: "o1", toolName: "offerAudio", input: {} }],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            toolCallId: "o1",
            toolName: "offerAudio",
            output: { type: "json", value: { outcome: "started" } },
          },
        ],
      },
    ];
    expect(prepareStudioStep({ stepNumber: 0, messages: continued })).toBeUndefined();
    const other: ModelMessage[] = [{ role: "user", content: "Make the audio, but softer first" }];
    expect(prepareStudioStep({ stepNumber: 0, messages: other })).toBeUndefined();
  });
});

describe("strict tools", () => {
  const UNSUPPORTED = ["minLength", "maxLength", "minimum", "maximum", "multipleOf", "maxItems", "exclusiveMinimum", "exclusiveMaximum"];

  /** Every place in a schema strict tool calling would refuse. */
  function strictProblems(node: unknown, at = "$"): string[] {
    if (Array.isArray(node)) return node.flatMap((n, i) => strictProblems(n, `${at}[${i}]`));
    if (node === null || typeof node !== "object") return [];
    const obj = node as Record<string, unknown>;
    const problems = Object.keys(obj)
      .filter((k) => UNSUPPORTED.includes(k))
      .map((k) => `${at}.${k}`);
    if (typeof obj.minItems === "number" && obj.minItems > 1) problems.push(`${at}.minItems`);
    if (obj.type === "object") {
      if (obj.additionalProperties !== false) problems.push(`${at} open`);
      const keys = Object.keys((obj.properties as object) ?? {});
      const required = (obj.required as string[] | undefined) ?? [];
      for (const key of keys) if (!required.includes(key)) problems.push(`${at}.${key} optional`);
    }
    for (const [key, value] of Object.entries(obj)) problems.push(...strictProblems(value, `${at}.${key}`));
    return problems;
  }

  it.each(Object.keys(studioTools))("%s is strict, with a schema strict mode accepts", async (name) => {
    const tool = studioTools[name as keyof typeof studioTools];
    expect(tool.strict).toBe(true);
    expect(strictProblems(await wire(tool))).toEqual([]);
  });

  it("still enforces the bounds the wire schema can only describe", async () => {
    const long = await validate(studioTools.setDetails, {
      title: "t".repeat(81),
      description: "d",
      tags: ["sleep", "bedtime"],
      type: "guided",
      durationMinutes: 10,
    });
    expect(long.success).toBe(false);
    const oneTag = await validate(studioTools.setDetails, {
      title: "t",
      description: "d",
      tags: ["sleep"],
      type: "guided",
      durationMinutes: 10,
    });
    expect(oneTag.success).toBe(false);
    const tooLong = await validate(studioTools.writeScript, { durationMinutes: 91, script: "Breathe." });
    expect(tooLong.success).toBe(false);
    const tinySubject = await validate(studioTools.makeCover, { subject: "ok", style: "photograph" });
    expect(tinySubject.success).toBe(false);
  });

  it("says the dropped bounds in the descriptions", async () => {
    const schema = (await wire(studioTools.setDetails)) as {
      properties: { title: { description: string }; tags: { description: string; minItems: number } };
    };
    expect(schema.properties.title.description).toContain("at most 80 characters");
    expect(schema.properties.tags.description).toContain("at least 2 items, at most 5 items");
    expect(schema.properties.tags.minItems).toBe(1);
  });

  it("asks offerAudio for a bed or null, and makeCover for a style", async () => {
    const audio = (await wire(studioTools.offerAudio)) as { required: string[]; properties: { ambience: { anyOf: unknown[] } } };
    expect(audio.required).toEqual(["ambience"]);
    expect(audio.properties.ambience.anyOf).toContainEqual({ type: "null" });
    const cover = (await wire(studioTools.makeCover)) as { required: string[] };
    expect(cover.required).toEqual(["subject", "style"]);
  });
});
