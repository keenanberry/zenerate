import { getVercelOidcToken } from "@vercel/oidc";
import { readPositiveInt } from "@/lib/ai/quota";

/**
 * The automatic check on a profile photo, before it is stored
 * (tasks/post-ship/image-moderation.md). OpenAI's moderation model
 * (`omni-moderation-latest`, free), reached through Vercel's AI Gateway as the
 * studio chat and covers are, so it needs no key of its own: the Gateway's
 * credential is AI_GATEWAY_API_KEY when set, otherwise the deployment's OIDC
 * token, the same order the `ai` package's gateway provider uses. The model id
 * takes no `openai/` prefix on this endpoint (the prefixed id is
 * model_not_found).
 *
 * The image goes as a base64 data URL; nothing is fetched from Storage and
 * nothing is stored until the check passes.
 */

export const MODERATION_URL = "https://ai-gateway.vercel.sh/v1/moderations";
export const MODERATION_MODEL = "omni-moderation-latest";

/** How long the check may take before the upload is refused as unchecked. */
export const MODERATION_TIMEOUT_MS = 10_000;

/**
 * Category scores that refuse a photo even when the model does not flag it.
 *
 * - `sexual/minors` is as strict as a score can be. OpenAI documents it as a
 *   text-only category, so for an image alone it scores 0 today; the line is
 *   here so it holds the day the model scores images for it.
 * - `sexual` is the image category that stands nearest to it, so it is held
 *   well below the model's own flagging point: a profile photo shows to
 *   strangers, and nothing sexual belongs in one. A beach photo can score in
 *   the low hundredths; explicit material scores near 1.
 */
export const STRICT_THRESHOLDS: Readonly<Record<string, number>> = {
  "sexual/minors": 0.01,
  sexual: 0.2,
};

export type ModerationResult =
  | { outcome: "allowed" }
  | { outcome: "rejected"; categories: string[] }
  | { outcome: "error"; detail: string };

interface ModerationResponse {
  results?: {
    flagged?: boolean;
    categories?: Record<string, boolean>;
    category_scores?: Record<string, number>;
  }[];
}

/**
 * The Gateway credential, or null when there is none: no AI_GATEWAY_API_KEY
 * and no OIDC token (a deployment always has one; locally it is a pulled
 * VERCEL_OIDC_TOKEN, .env.example).
 */
export async function gatewayCredential(): Promise<string | null> {
  const key = process.env.AI_GATEWAY_API_KEY?.trim();
  if (key) return key;
  try {
    return (await getVercelOidcToken()) || null;
  } catch {
    return null;
  }
}

/** Ask the moderation model about one image. Never throws. */
export async function moderateImage(
  bytes: Uint8Array,
  type: string,
  credential: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ModerationResult> {
  const dataUrl = `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
  let res: Response;
  try {
    res = await fetchImpl(MODERATION_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODERATION_MODEL,
        input: [{ type: "image_url", image_url: { url: dataUrl } }],
      }),
      signal: AbortSignal.timeout(MODERATION_TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { outcome: "error", detail: timedOut ? "timed out" : `request failed: ${String(error)}` };
  }

  let body: ModerationResponse | null = null;
  try {
    body = (await res.json()) as ModerationResponse;
  } catch {
    // An unreadable body is handled below, with the status.
  }
  if (!res.ok) return { outcome: "error", detail: `HTTP ${res.status}` };

  const result = body?.results?.[0];
  if (!result || typeof result.flagged !== "boolean") {
    return { outcome: "error", detail: "unexpected response" };
  }

  const categories = new Set(
    Object.entries(result.categories ?? {})
      .filter(([, on]) => on === true)
      .map(([name]) => name),
  );
  for (const [name, threshold] of Object.entries(STRICT_THRESHOLDS)) {
    const score = result.category_scores?.[name];
    if (typeof score === "number" && score > threshold) categories.add(name);
  }
  if (result.flagged || categories.size > 0) {
    return { outcome: "rejected", categories: [...categories].sort() };
  }
  return { outcome: "allowed" };
}

/**
 * Photo uploads per user per rolling 24 hours, counted in the
 * service-role-only avatar_upload_events ledger. Each upload that reaches the
 * check counts, refused or not. Changing a photo a few times while choosing
 * is normal; this stops one account from filling Storage or spending the
 * check on a loop.
 */
export function getDailyAvatarUploadLimit(): number {
  return readPositiveInt("PER_USER_DAILY_AVATAR_UPLOADS", 10);
}
