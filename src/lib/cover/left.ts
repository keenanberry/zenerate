/**
 * The line under an enlarged cover in the studio: how many more covers the
 * person can ask for. Null when the count is unknown (no cover was made in
 * this chat), so nothing is claimed.
 */
export function coversLeftLabel(left: number | null): string | null {
  if (left === null) return null;
  if (left <= 0) return "This meditation has had all its covers, so this one stays.";
  return left === 1 ? "You can ask for 1 more cover." : `You can ask for ${left} more covers.`;
}

/** What the composer is filled with when the person asks for a different cover. */
export const DIFFERENT_COVER_PROMPT = "Make a different cover: ";
