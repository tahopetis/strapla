import { asc, count, eq, isNull } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import {
  recurringOpsItems,
  spendCategories,
  spendEntries,
  type SpendCategory,
} from '@/db/schema';

/**
 * Read queries for the administrator-managed spend-category list (BR-22,
 * issue #107). The list is reference data: it is never deleted, only renamed,
 * reordered and deactivated.
 */

/**
 * Every category in display order: sort order, then name. The same order the
 * spend and recurring-ops pickers use, so a reorder is visible in all three
 * places from one write.
 */
export async function listSpendCategoryRows(
  executor: Pick<Db, 'select'> = getDb(),
): Promise<SpendCategory[]> {
  return executor
    .select()
    .from(spendCategories)
    .orderBy(asc(spendCategories.sortOrder), asc(spendCategories.name));
}

export interface SpendCategoryRow {
  category: SpendCategory;
  /** Live spend entries that reference the category (voided entries excluded). */
  spendEntryCount: number;
  /** Live recurring ops items that reference the category. */
  recurringOpsCount: number;
}

/** One grouped count row: the category it belongs to, and how many records use it. */
export interface SpendCategoryUsageCount {
  categoryId: string | null;
  value: number | string | bigint;
}

/**
 * Merge the grouped usage counts onto the category rows.
 *
 * The counts are grouped in their own queries rather than correlated subqueries
 * in the category select: an interpolated column reference renders unqualified
 * (`"id"`), which inside the subquery resolves to the *inner* table's `id` and
 * silently returns zero. Grouping makes that class of mistake impossible to
 * write, and this merge is pure so it is unit tested.
 */
export function withUsageCounts(
  categories: readonly SpendCategory[],
  spendCounts: readonly SpendCategoryUsageCount[],
  recurringCounts: readonly SpendCategoryUsageCount[],
): SpendCategoryRow[] {
  const spendByCategory = new Map<string, number>();
  for (const row of spendCounts) {
    if (row.categoryId) spendByCategory.set(row.categoryId, Number(row.value));
  }
  const recurringByCategory = new Map<string, number>();
  for (const row of recurringCounts) {
    if (row.categoryId) recurringByCategory.set(row.categoryId, Number(row.value));
  }
  return categories.map((category) => ({
    category,
    spendEntryCount: spendByCategory.get(category.id) ?? 0,
    recurringOpsCount: recurringByCategory.get(category.id) ?? 0,
  }));
}

/**
 * Every category with the live records that reference it, so the administrator
 * sees what retiring one would affect before deactivating it. Voided records
 * keep their stored name but no longer count as usage.
 */
export async function listSpendCategoriesWithUsage(
  executor: Pick<Db, 'select'> = getDb(),
): Promise<SpendCategoryRow[]> {
  const [categories, spendCounts, recurringCounts] = await Promise.all([
    listSpendCategoryRows(executor),
    executor
      .select({ categoryId: spendEntries.categoryId, value: count() })
      .from(spendEntries)
      .where(isNull(spendEntries.voidedAt))
      .groupBy(spendEntries.categoryId),
    executor
      .select({ categoryId: recurringOpsItems.categoryId, value: count() })
      .from(recurringOpsItems)
      .where(isNull(recurringOpsItems.voidedAt))
      .groupBy(recurringOpsItems.categoryId),
  ]);

  return withUsageCounts(categories, spendCounts, recurringCounts);
}

/** The count on the Administration hub card. */
export async function countActiveSpendCategories(): Promise<number> {
  const rows = await getDb()
    .select({ value: count() })
    .from(spendCategories)
    .where(eq(spendCategories.isActive, true));
  return Number(rows[0]?.value ?? 0);
}
