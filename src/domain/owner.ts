/**
 * Shared Owner vocabulary (issue #165).
 *
 * Owner is the optional accountable owner / division label on a strategic
 * initiative, annual program, project and recurring ops item. It is free text
 * (trimmed, at most 160 characters); the suggestion list is built from the
 * values already used in the current strategic plan, never from a separate
 * administrator-managed list.
 */

export const OWNER_MAX_LENGTH = 160;

/** How a report shows a record whose owner is blank. */
export const UNASSIGNED_OWNER_LABEL = 'Unassigned';

/** The owner as shown in reports: a blank owner reads as Unassigned. */
export function ownerDisplayName(owner: string | null | undefined): string {
  const trimmed = owner?.trim();
  return trimmed ? trimmed : UNASSIGNED_OWNER_LABEL;
}

/** The trimmed, case-folded grouping key of an Owner; blank is the empty key. */
export function ownerGroupKey(owner: string | null | undefined): string {
  const trimmed = (owner ?? '').trim();
  return trimmed === '' ? '' : trimmed.toLowerCase();
}

/**
 * The trimmed owner value for storage, or null when blank. The caller reports
 * an over-long value through the returned flag with the Owner vocabulary.
 */
export function normaliseOwnerValue(owner: string | null | undefined): {
  value: string | null;
  tooLong: boolean;
} {
  const trimmed = (owner ?? '').trim();
  if (!trimmed) return { value: null, tooLong: false };
  return { value: trimmed, tooLong: trimmed.length > OWNER_MAX_LENGTH };
}

const ownerCollator = new Intl.Collator('en', { sensitivity: 'base' });

/**
 * Deterministic case-insensitive ordering. The collator gives the natural
 * alphabetic order; the code-unit tiebreak makes two spellings that compare
 * equal still sort the same way everywhere.
 */
function compareOwners(left: string, right: string): number {
  return ownerCollator.compare(left, right) || (left < right ? -1 : left > right ? 1 : 0);
}

/**
 * One canonical display spelling per Owner group, chosen deterministically:
 * the most frequent spelling, ties broken by deterministic case-insensitive
 * order. Blank owners have no spelling and are absent from the map. Shared by
 * suggestions and the division report so the two never pick different casing.
 */
export function canonicalOwnerSpellings(
  owners: Iterable<string | null | undefined>,
): Map<string, string> {
  const countsByKey = new Map<string, Map<string, number>>();
  for (const raw of owners) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    const counts = countsByKey.get(key) ?? new Map<string, number>();
    counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
    countsByKey.set(key, counts);
  }
  const canonical = new Map<string, string>();
  for (const [key, counts] of countsByKey) {
    let bestSpelling = '';
    let bestCount = -1;
    for (const [spelling, count] of counts) {
      if (
        count > bestCount ||
        (count === bestCount && compareOwners(spelling, bestSpelling) < 0)
      ) {
        bestSpelling = spelling;
        bestCount = count;
      }
    }
    canonical.set(key, bestSpelling);
  }
  return canonical;
}

/**
 * The shared Owner suggestion list: non-blank values, trimmed, deduplicated
 * case-insensitively and sorted deterministically.
 */
export function normaliseOwnerSuggestions(
  owners: Iterable<string | null | undefined>,
): string[] {
  return [...canonicalOwnerSpellings(owners).values()].sort(compareOwners);
}
