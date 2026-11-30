import { asc, eq, sql } from 'drizzle-orm';
import { getDb, type Db } from '@/db/client';
import { spendCategories, type SpendCategory } from '@/db/schema';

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

/**
 * Every category with the live records that reference it, so the administrator
 * sees what retiring one would affect before deactivating it. Voided records
 * keep their stored name but no longer count as usage.
 */
export async function listSpendCategoriesWithUsage(): Promise<SpendCategoryRow[]> {
  const rows = await getDb()
    .select({
      category: spendCategories,
      spendEntryCount: sql<string>`(
        select count(*) from spend_entries
        where spend_entries.category_id = ${spendCategories.id}
          and spend_entries.voided_at is null
      )::text`,
      recurringOpsCount: sql<string>`(
        select count(*) from recurring_ops_items
        where recurring_ops_items.category_id = ${spendCategories.id}
          and recurring_ops_items.voided_at is null
      )::text`,
    })
    .from(spendCategories)
    .orderBy(asc(spendCategories.sortOrder), asc(spendCategories.name));

  return rows.map((row) => ({
    category: row.category,
    spendEntryCount: Number(row.spendEntryCount ?? '0'),
    recurringOpsCount: Number(row.recurringOpsCount ?? '0'),
  }));
}

/** The count on the Administration hub card. */
export async function countActiveSpendCategories(): Promise<number> {
  const rows = await getDb()
    .select({ value: sql<string>`count(*)::text` })
    .from(spendCategories)
    .where(eq(spendCategories.isActive, true));
  return Number(rows[0]?.value ?? '0');
}
