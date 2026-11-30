import { describe, expect, it } from 'vitest';
import type { SpendCategory } from '@/db/schema';
import { withUsageCounts } from './spend-categories';

/**
 * The usage line on Administration → Spend categories (issue #107). The counts
 * are grouped per category and merged here; the regression at HEAD was a
 * correlated subquery whose unqualified `"id"` resolved to the inner table, so
 * every category rendered "Not used yet" while records did reference it.
 */

function category(id: string, name: string): SpendCategory {
  const at = new Date('2026-11-30T00:00:00Z');
  return { id, name, sortOrder: 0, isActive: true, createdAt: at, updatedAt: at };
}

describe('withUsageCounts', () => {
  it('merges grouped counts onto the matching category', () => {
    const rows = withUsageCounts(
      [category('travel', 'Travel'), category('hardware', 'Hardware')],
      [{ categoryId: 'hardware', value: 2 }],
      [{ categoryId: 'travel', value: 1 }],
    );

    expect(rows).toEqual([
      {
        category: expect.objectContaining({ id: 'travel', name: 'Travel' }),
        spendEntryCount: 0,
        recurringOpsCount: 1,
      },
      {
        category: expect.objectContaining({ id: 'hardware', name: 'Hardware' }),
        spendEntryCount: 2,
        recurringOpsCount: 0,
      },
    ]);
  });

  it('defaults a category with no records to zero and ignores a null grouping key', () => {
    const rows = withUsageCounts(
      [category('unused', 'Unclassified')],
      [{ categoryId: null, value: 4 }],
      [],
    );

    expect(rows[0]).toMatchObject({ spendEntryCount: 0, recurringOpsCount: 0 });
  });

  it('coerces the driver count (bigint or text) to a number', () => {
    const rows = withUsageCounts(
      [category('a', 'A')],
      [{ categoryId: 'a', value: '3' }],
      [{ categoryId: 'a', value: 5n }],
    );

    expect(rows[0]).toMatchObject({ spendEntryCount: 3, recurringOpsCount: 5 });
  });

  it('keeps display order when counts arrive in a different order', () => {
    const rows = withUsageCounts(
      [category('first', 'First'), category('second', 'Second')],
      [
        { categoryId: 'second', value: 1 },
        { categoryId: 'first', value: 1 },
      ],
      [],
    );

    expect(rows.map((row) => row.category.id)).toEqual(['first', 'second']);
  });
});
