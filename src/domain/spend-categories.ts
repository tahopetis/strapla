/**
 * Administrator-managed spend categories (charter §4, BR-22; issue #107).
 *
 * Money rules stay in src/domain; this module holds the category rules that the
 * admin page and its actions share: the duplicate-name refusal, the move
 * neighbour of the ordering controls, the usage label and the next sort order.
 * Pure functions, no I/O.
 */

/** A spend category as a row the rules need: its name and whether it is retired. */
export interface SpendCategoryNameRow {
  name: string;
  isActive: boolean;
}

/**
 * Why a create or a rename cannot use this name, or null when it can.
 *
 * Names are unique regardless of the row's status: deactivating a category does
 * not free its name, because reactivation puts it back and a duplicate would
 * make the retired row indistinguishable. The comparison is case-insensitive,
 * so "hardware" cannot shadow "Hardware". The message names the blocking state,
 * so the administrator knows whether to pick another name or reactivate the
 * retired row (issue #107).
 */
export function spendCategoryConflictMessage(
  name: string,
  existing: readonly SpendCategoryNameRow[],
): string | null {
  const wanted = name.trim().toLowerCase();
  const active = existing.some(
    (row) => row.isActive && row.name.trim().toLowerCase() === wanted,
  );
  if (active) return `A spend category named “${name.trim()}” already exists.`;
  const inactive = existing.some(
    (row) => !row.isActive && row.name.trim().toLowerCase() === wanted,
  );
  if (inactive) {
    return `An inactive spend category already uses the name “${name.trim()}”. Reactivate it instead.`;
  }
  return null;
}

/**
 * The row a Move up / Move down control swaps with, or null at the edge (or for
 * a stale id). `rows` must be in the order the page renders — sort order, then
 * name — the same contract the custom-field reorder uses. The page disables the
 * control at the edge; a null here is a stale-page race and is handled as a
 * no-op with an explanatory flash.
 */
export function spendCategoryMoveNeighbour(
  rows: readonly { id: string }[],
  id: string,
  direction: 'up' | 'down',
): string | null {
  const index = rows.findIndex((row) => row.id === id);
  if (index === -1) return null;
  const neighbour = direction === 'up' ? index - 1 : index + 1;
  return rows[neighbour]?.id ?? null;
}

/**
 * The usage line beside a category: how many live records reference it. Only
 * non-zero kinds are listed, so the line answers "what would retiring this
 * affect?" without two zeros (issue #107). A category with no records is
 * "Not used yet": it can be deactivated without affecting history.
 */
export function spendCategoryUsageLabel(spendEntries: number, recurringOpsItems: number): string {
  const parts: string[] = [];
  if (spendEntries > 0) {
    parts.push(`${spendEntries} spend ${spendEntries === 1 ? 'entry' : 'entries'}`);
  }
  if (recurringOpsItems > 0) {
    parts.push(
      `${recurringOpsItems} recurring ops ${recurringOpsItems === 1 ? 'item' : 'items'}`,
    );
  }
  return parts.length === 0 ? 'Not used yet' : parts.join(' · ');
}

/** The position a newly created category takes: after every existing row. */
export function nextSpendCategorySortOrder(rows: readonly { sortOrder: number }[]): number {
  let next = 0;
  for (const row of rows) {
    if (row.sortOrder >= next) next = row.sortOrder + 1;
  }
  return next;
}

/** A select option, the shape every category picker and form already uses. */
export interface SpendCategoryOption {
  value: string;
  label: string;
}

/**
 * The options of a spend-category picker on an **edit** form (issue #107). The
 * pickers offer active categories only, but a record may still point at one that
 * was deactivated after the fact: without its stored option the select falls back
 * to "No category" and a routine edit would silently drop the classification.
 * The stored inactive row is appended, labelled as inactive, so the edit keeps
 * the name (and only a deliberate pick can change it).
 */
export function spendCategoryOptionsForEdit(
  active: readonly SpendCategoryOption[],
  current: { id: string | null; name: string | null },
): SpendCategoryOption[] {
  if (!current.id) return [...active];
  if (active.some((option) => option.value === current.id)) return [...active];
  return [
    ...active,
    { value: current.id, label: `${current.name ?? 'Retired category'} (inactive)` },
  ];
}
