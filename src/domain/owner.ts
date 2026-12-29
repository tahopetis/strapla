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
 * The shared Owner suggestion list: non-blank values, trimmed, deduplicated
 * case-insensitively and sorted deterministically. When two records use the
 * same spelling with different casing, the lexicographically smaller original
 * is kept so the result never depends on query row order.
 */
export function normaliseOwnerSuggestions(
  owners: Iterable<string | null | undefined>,
): string[] {
  const byKey = new Map<string, string>();
  for (const raw of owners) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    const existing = byKey.get(key);
    if (existing === undefined || compareOwners(trimmed, existing) < 0) {
      byKey.set(key, trimmed);
    }
  }
  return [...byKey.values()].sort(compareOwners);
}
