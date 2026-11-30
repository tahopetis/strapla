'use server';

import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { spendCategories, type SpendCategory } from '@/db/schema';
import {
  spendCategoryCreateSchema,
  spendCategoryMoveSchema,
  spendCategoryRenameSchema,
  spendCategoryStatusSchema,
  type SpendCategoryCreateInput,
  type SpendCategoryRenameInput,
} from '@/domain/inputs';
import {
  nextSpendCategorySortOrder,
  spendCategoryConflictMessage,
  spendCategoryMoveNeighbour,
} from '@/domain/spend-categories';
import type { FormState } from '@/lib/form-state';
import {
  FormError,
  actionUser,
  failureState,
  finishWith,
  validateForm,
} from '@/server/actions/common';
import { recordAudit } from '@/server/audit';
import { listSpendCategoryRows } from './spend-categories';

/**
 * Mutations for the administrator-managed spend-category list (charter §4,
 * BR-22; issue #107).
 *
 * The list is reference data with no delete: a category is created, renamed,
 * reordered, or retired by deactivation. Every mutation writes its audit entry in
 * the same transaction, so a category cannot exist without its trail. Order is a
 * display preference (no reason, like the custom-field order); a name change and
 * a status change are record edits and require a reason.
 */

const PAGE = '/admin/spend-categories';

function categorySnapshot(
  category: Pick<SpendCategory, 'name' | 'sortOrder' | 'isActive'>,
): Record<string, unknown> {
  return { name: category.name, sortOrder: category.sortOrder, isActive: category.isActive };
}

/**
 * The duplicate-name refusal, shared by create and rename: names are unique
 * regardless of status, case-insensitively, so a retired row keeps its name for
 * the history that displays it (issue #107).
 */
function assertNameFree(
  name: string,
  existing: readonly Pick<SpendCategory, 'id' | 'name' | 'isActive'>[],
  excludeId?: string,
): void {
  const others = excludeId === undefined ? existing : existing.filter((row) => row.id !== excludeId);
  const message = spendCategoryConflictMessage(name, others);
  if (message) throw new FormError(message);
}

async function createSpendCategory(
  userId: string,
  input: SpendCategoryCreateInput,
): Promise<SpendCategory> {
  let created: SpendCategory | undefined;
  await getDb().transaction(async (tx) => {
    const existing = await listSpendCategoryRows(tx);
    assertNameFree(input.name, existing);
    [created] = await tx
      .insert(spendCategories)
      .values({
        name: input.name,
        // A new category appends to the end of the list (issue #107).
        sortOrder: nextSpendCategorySortOrder(existing),
      })
      .returning();
    if (!created) throw new Error('failed to create the spend category');
    await recordAudit(tx, {
      actorUserId: userId,
      action: 'spend_category_create',
      entityType: 'spend_category',
      entityId: created.id,
      after: categorySnapshot(created),
    });
  });
  if (!created) throw new Error('failed to create the spend category');
  return created;
}

export async function createSpendCategoryAction(
  previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await actionUser();
  const parsed = validateForm(previous, spendCategoryCreateSchema, formData);
  if (!parsed.ok) return parsed.state;

  let created: SpendCategory;
  try {
    created = await createSpendCategory(actor.id, parsed.data);
  } catch (error) {
    return failureState(previous, error, parsed.values);
  }
  finishWith(PAGE, `Spend category “${created.name}” added.`);
}

async function renameSpendCategory(
  userId: string,
  input: SpendCategoryRenameInput,
): Promise<SpendCategory> {
  let updated: SpendCategory | undefined;
  await getDb().transaction(async (tx) => {
    const existing = await listSpendCategoryRows(tx);
    const current = existing.find((row) => row.id === input.id);
    if (!current) throw new FormError('That spend category no longer exists.');
    assertNameFree(input.name, existing, current.id);
    [updated] = await tx
      .update(spendCategories)
      .set({ name: input.name, updatedAt: new Date() })
      .where(eq(spendCategories.id, current.id))
      .returning();
    if (!updated) throw new FormError('That spend category no longer exists.');
    await recordAudit(tx, {
      actorUserId: userId,
      action: 'spend_category_update',
      entityType: 'spend_category',
      entityId: current.id,
      before: categorySnapshot(current),
      after: categorySnapshot(updated),
      reason: input.reason,
    });
  });
  if (!updated) throw new FormError('That spend category no longer exists.');
  return updated;
}

export async function renameSpendCategoryAction(
  previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await actionUser();
  const parsed = validateForm(previous, spendCategoryRenameSchema, formData);
  if (!parsed.ok) return parsed.state;

  let updated: SpendCategory;
  try {
    updated = await renameSpendCategory(actor.id, parsed.data);
  } catch (error) {
    return failureState(previous, error, parsed.values);
  }
  finishWith(PAGE, `Spend category “${updated.name}” renamed.`);
}

/**
 * Reorders one category (issue #107). The two neighbours swap `sortOrder`; the
 * audit entry records both positions and the row it swapped with, so the
 * traceback shows who moved what — a reorder is a reversible display preference,
 * not a record edit, so it needs no reason. A stale edge is a no-op with an
 * explanatory flash rather than a refusal.
 */
async function moveSpendCategory(
  userId: string,
  input: { id: string; direction: 'up' | 'down' },
): Promise<{ name: string; atEdge: boolean }> {
  let result: { name: string; atEdge: boolean } = { name: '', atEdge: true };
  await getDb().transaction(async (tx) => {
    const rows = await listSpendCategoryRows(tx);
    const current = rows.find((row) => row.id === input.id);
    if (!current) throw new FormError('That spend category no longer exists.');
    const neighbourId = spendCategoryMoveNeighbour(rows, current.id, input.direction);
    const neighbour = neighbourId ? rows.find((row) => row.id === neighbourId) : undefined;
    if (!neighbour) {
      result = { name: current.name, atEdge: true };
      return;
    }

    await tx
      .update(spendCategories)
      .set({ sortOrder: neighbour.sortOrder, updatedAt: new Date() })
      .where(eq(spendCategories.id, current.id));
    await tx
      .update(spendCategories)
      .set({ sortOrder: current.sortOrder, updatedAt: new Date() })
      .where(eq(spendCategories.id, neighbour.id));

    await recordAudit(tx, {
      actorUserId: userId,
      action: 'spend_category_reorder',
      entityType: 'spend_category',
      entityId: current.id,
      before: {
        name: current.name,
        sortOrder: current.sortOrder,
        swappedWith: neighbour.name,
      },
      after: {
        name: current.name,
        sortOrder: neighbour.sortOrder,
        swappedWith: neighbour.name,
      },
    });
    result = { name: current.name, atEdge: false };
  });
  return result;
}

export async function moveSpendCategoryAction(
  previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await actionUser();
  const parsed = validateForm(previous, spendCategoryMoveSchema, formData);
  if (!parsed.ok) return parsed.state;

  let result: { name: string; atEdge: boolean };
  try {
    result = await moveSpendCategory(actor.id, parsed.data);
  } catch (error) {
    return failureState(previous, error, parsed.values);
  }
  if (result.atEdge) {
    finishWith(
      PAGE,
      `“${result.name}” is already at the ${parsed.data.direction === 'up' ? 'top' : 'bottom'} of the list.`,
    );
  }
  finishWith(PAGE, `“${result.name}” moved ${parsed.data.direction}.`);
}

async function requireCategory(
  executor: Pick<ReturnType<typeof getDb>, 'select'>,
  id: string,
): Promise<SpendCategory> {
  const rows = await executor
    .select()
    .from(spendCategories)
    .where(eq(spendCategories.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) throw new FormError('That spend category no longer exists.');
  return row;
}

/**
 * Deactivation and reactivation (issue #107). The row is kept — there is no
 * delete (BR-24) — so historical records keep displaying its name; only the
 * pickers filter on `isActive`. The change is a record edit, so it needs a
 * reason and an audited before/after.
 */
async function setSpendCategoryActive(
  userId: string,
  input: { id: string; reason: string },
  isActive: boolean,
): Promise<SpendCategory> {
  let updated: SpendCategory | undefined;
  await getDb().transaction(async (tx) => {
    const current = await requireCategory(tx, input.id);
    if (current.isActive === isActive) {
      throw new FormError(
        isActive ? 'That spend category is already active.' : 'That spend category is already inactive.',
      );
    }
    [updated] = await tx
      .update(spendCategories)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(spendCategories.id, current.id))
      .returning();
    if (!updated) throw new FormError('That spend category no longer exists.');
    await recordAudit(tx, {
      actorUserId: userId,
      action: isActive ? 'spend_category_reactivate' : 'spend_category_deactivate',
      entityType: 'spend_category',
      entityId: current.id,
      before: categorySnapshot(current),
      after: categorySnapshot(updated),
      reason: input.reason,
    });
  });
  if (!updated) throw new FormError('That spend category no longer exists.');
  return updated;
}

export async function deactivateSpendCategoryAction(
  previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await actionUser();
  const parsed = validateForm(previous, spendCategoryStatusSchema, formData);
  if (!parsed.ok) return parsed.state;

  let updated: SpendCategory;
  try {
    updated = await setSpendCategoryActive(actor.id, parsed.data, false);
  } catch (error) {
    return failureState(previous, error, parsed.values);
  }
  finishWith(PAGE, `Spend category “${updated.name}” deactivated.`);
}

export async function reactivateSpendCategoryAction(
  previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const actor = await actionUser();
  const parsed = validateForm(previous, spendCategoryStatusSchema, formData);
  if (!parsed.ok) return parsed.state;

  let updated: SpendCategory;
  try {
    updated = await setSpendCategoryActive(actor.id, parsed.data, true);
  } catch (error) {
    return failureState(previous, error, parsed.values);
  }
  finishWith(PAGE, `Spend category “${updated.name}” reactivated.`);
}
