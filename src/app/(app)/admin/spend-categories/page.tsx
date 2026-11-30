import type { Metadata } from 'next';
import Link from 'next/link';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Form, HiddenField, ReasonField, SubmitButton, TextField } from '@/components/form';
import { Badge, Card, EmptyState, Flash, PageHeader, secondaryButtonClass } from '@/components/ui';
import type { SpendCategory } from '@/db/schema';
import { spendCategoryUsageLabel } from '@/domain/spend-categories';
import { requireUser } from '@/server/auth/session';
import {
  createSpendCategoryAction,
  deactivateSpendCategoryAction,
  moveSpendCategoryAction,
  reactivateSpendCategoryAction,
  renameSpendCategoryAction,
} from '@/server/admin/spend-category-actions';
import {
  listSpendCategoriesWithUsage,
  type SpendCategoryRow,
} from '@/server/admin/spend-categories';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Spend categories' };

/**
 * Administration -> Spend categories (charter §4, BR-22; issue #107).
 *
 * The list is reference data: every spend entry and recurring ops item picks
 * from it, and it is never deleted. Create, rename, reorder, deactivate and
 * reactivate happen here; deactivation is how a category is retired, and the
 * usage line says what retiring it would affect.
 */

function MoveCategoryButton({
  id,
  direction,
  disabled,
}: {
  id: string;
  direction: 'up' | 'down';
  disabled: boolean;
}) {
  const label = direction === 'up' ? 'Move up' : 'Move down';
  if (disabled) {
    return (
      <button
        type="button"
        disabled
        className={`${secondaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
      >
        {label}
      </button>
    );
  }
  return (
    <Form action={moveSpendCategoryAction}>
      <HiddenField name="id" value={id} />
      <HiddenField name="direction" value={direction} />
      <SubmitButton variant="secondary" pendingLabel="Moving…">
        {label}
      </SubmitButton>
    </Form>
  );
}

/**
 * Deactivate / reactivate confirmation. Both directions are the same reasoned
 * dialog with a different action, so one component keeps the copy and the reason
 * field identical for the two (issue #107).
 */
function CategoryStatusDialog({ category }: { category: SpendCategory }) {
  const active = category.isActive;
  return (
    <ConfirmDialog
      action={active ? deactivateSpendCategoryAction : reactivateSpendCategoryAction}
      triggerLabel={active ? 'Deactivate category' : 'Reactivate category'}
      title={`${active ? 'Deactivate' : 'Reactivate'} “${category.name}”?`}
      consequence={
        active
          ? 'Deactivating removes it from the spend and recurring-ops forms; records that already use it keep its name.'
          : 'Reactivating puts it back in the spend and recurring-ops forms at its stored position.'
      }
      confirmLabel={active ? 'Deactivate category' : 'Reactivate category'}
      pendingLabel={active ? 'Deactivating…' : 'Reactivating…'}
    >
      <HiddenField name="id" value={category.id} />
      <ReasonField hint="Required: recorded in the audit trail." />
    </ConfirmDialog>
  );
}

function CategoryRow({
  row,
  isFirst,
  isLast,
}: {
  row: SpendCategoryRow;
  isFirst: boolean;
  isLast: boolean;
}) {
  const { category, spendEntryCount, recurringOpsCount } = row;
  const usage = spendCategoryUsageLabel(spendEntryCount, recurringOpsCount);
  return (
    <li className="rounded border border-slate-200 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{category.name}</p>
          <p className="mt-1 text-sm text-slate-600">{usage}</p>
        </div>
        {category.isActive ? (
          <Badge tone="success">active</Badge>
        ) : (
          <Badge tone="warning">inactive</Badge>
        )}
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-2">
        <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
          <MoveCategoryButton id={category.id} direction="up" disabled={isFirst} />
          <MoveCategoryButton id={category.id} direction="down" disabled={isLast} />
        </div>

        <details>
          <summary className="cursor-pointer text-sm font-medium text-slate-700">Rename</summary>
          <Form action={renameSpendCategoryAction} className="mt-4 grid gap-3 sm:grid-cols-2">
            <HiddenField name="id" value={category.id} />
            <TextField
              label="Category name"
              name="name"
              defaultValue={category.name}
              required
              maxLength={80}
            />
            <div className="sm:col-span-2">
              <ReasonField hint="Required: recorded in the audit trail." />
            </div>
            <div className="sm:col-span-2">
              <SubmitButton>Save name</SubmitButton>
            </div>
          </Form>
        </details>

        <div className="flex items-start">
          <CategoryStatusDialog category={category} />
        </div>
      </div>
    </li>
  );
}

export default async function SpendCategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;
  await requireUser();
  const rows = await listSpendCategoriesWithUsage();

  return (
    <div>
      <PageHeader
        title="Spend categories"
        description="The list behind every spend entry and recurring ops item. Retire a category by deactivating it; records that used it keep its name."
        actions={
          <Link href="/admin" className="text-sm text-slate-600 hover:text-slate-900">
            ← Administration
          </Link>
        }
      />
      <Flash error={error} message={message} />

      <div className="space-y-6">
        <Card
          title="Add a category"
          description="A new category appends to the end of the list. Names are unique, including the retired ones."
        >
          <Form action={createSpendCategoryAction} className="grid gap-4 sm:grid-cols-2">
            <TextField label="Category name" name="name" required maxLength={80} placeholder="Travel" />
            <div className="flex items-end">
              <SubmitButton>Add category</SubmitButton>
            </div>
          </Form>
        </Card>

        <Card
          title="Categories"
          description="In display order: the spend and recurring-ops forms follow it. Deactivated categories are kept for the records that already use them and are never deleted."
          actions={<Badge>{rows.length}</Badge>}
        >
          {rows.length === 0 ? (
            <EmptyState>No spend categories yet. Add the first one above.</EmptyState>
          ) : (
            <ul aria-label="Spend categories" className="space-y-3">
              {rows.map((row, index) => (
                <CategoryRow
                  key={row.category.id}
                  row={row}
                  isFirst={index === 0}
                  isLast={index === rows.length - 1}
                />
              ))}
            </ul>
          )}
          <p className="mt-4 text-xs text-slate-500">
            Categories are never deleted: deactivation is how one is retired, which keeps every
            historical record readable. Renaming and status changes are audited with a reason;
            reordering is a display preference and is audited without one.
          </p>
        </Card>
      </div>
    </div>
  );
}
