import { Fragment } from 'react';
import Link from 'next/link';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { CustomFieldInputs, CustomFieldsPanel } from '@/components/custom-fields';
import { DEFAULT_INSTANCE_SETTINGS } from '@/domain/instance-settings';
import {
  Form,
  HiddenField,
  MoneyField,
  OwnerField,
  ReasonField,
  SelectField,
  SubmitButton,
  TextAreaField,
  TextField,
} from '@/components/form';
import { Modal, ModalCloseButton } from '@/components/modal';
import { DataTable } from '@/components/data-table';
import { Badge, Card, EmptyState, Money, Td, Th, primaryButtonClass } from '@/components/ui';
import { CORRECTION_BANNER, CORRECTED_AFTER_CLOSE_LABEL } from '@/domain/corrections';
import type { CustomFieldDefinition, CustomFieldValues } from '@/domain/custom-fields';
import { spendCategoryOptionsForEdit } from '@/domain/spend-categories';
import { ownerDisplayName } from '@/domain/owner';
import type { AnnualPlanDetail, RecurringOpsRow } from '@/server/plan/annual-queries';
import {
  createRecurringOpsAction,
  updateRecurringOpsAction,
  voidRecurringOpsAction,
} from '@/server/plan/recurring-actions';

/** One header per column in the recurring-ops register below. */
const RECURRING_OPS_COLUMNS = 7;

export function RecurringOpsSection({
  detail,
  editable,
  correctable,
  correctedRecords,
  customFields,
  customValues,
  timeZone = DEFAULT_INSTANCE_SETTINGS.timeZone,
  ownerSuggestions,
  returnTo,
}: {
  detail: AnnualPlanDetail;
  editable: boolean;
  /** A closed year: show the correction affordance on existing items (ADR-0007 §7). */
  correctable: boolean;
  correctedRecords: ReadonlySet<string>;
  customFields: readonly CustomFieldDefinition[];
  customValues: Map<string, CustomFieldValues>;
  /** Time zone of the instance, for date-valued custom fields. */
  timeZone?: string;
  /** Owner-name suggestions for the shared owner input (#165). */
  ownerSuggestions: readonly string[];
  returnTo: string;
}) {
  return (
    <Card
      title="Recurring operations"
      description="Opex-only annual budget items such as leased lines, existing maintenance and subscriptions. They are not linked to an SI and have no projects; commitments and spend are managed on the item page."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{detail.recurringOps.length}</Badge>
          {editable ? (
            <Modal
              triggerLabel="Add recurring ops item"
              triggerClassName={primaryButtonClass}
              title="Add recurring ops item"
              description="The annual opex budget is the ceiling; carry-in comes from an opening balance or a prior-year carry-over."
              className="max-w-3xl"
            >
              <RecurringOpsCreateForm
                detail={detail}
                customFields={customFields}
                ownerSuggestions={ownerSuggestions}
                returnTo={returnTo}
              />
            </Modal>
          ) : null}
        </div>
      }
    >
      {detail.recurringOps.length === 0 ? (
        <EmptyState>No recurring ops items in this annual plan yet.</EmptyState>
      ) : (
        <DataTable tableKey="recurring-ops">
          <thead>
            <tr>
              <Th>Item</Th>
              <Th>Category</Th>
              <Th>Owner</Th>
              <Th>Opex budget</Th>
              <Th>Carry-in</Th>
              <Th>Available</Th>
              <Th />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {detail.recurringOps.map((row) => (
              <RecurringOpsRegisterRow
                key={row.item.id}
                row={row}
                detail={detail}
                editable={editable}
                correctable={correctable}
                corrected={correctedRecords.has(row.item.id)}
                customFields={customFields}
                customValues={customValues.get(row.item.id)}
                timeZone={timeZone}
                ownerSuggestions={ownerSuggestions}
                returnTo={returnTo}
              />
            ))}
          </tbody>
        </DataTable>
      )}
    </Card>
  );
}

function RecurringOpsCreateForm({
  detail,
  customFields,
  ownerSuggestions,
  returnTo,
}: {
  detail: AnnualPlanDetail;
  customFields: readonly CustomFieldDefinition[];
  ownerSuggestions: readonly string[];
  returnTo: string;
}) {
  return (
    <Form action={createRecurringOpsAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <HiddenField name="annualPlanId" value={detail.annualPlan.id} />
      <HiddenField name="returnTo" value={returnTo} />
      <TextField
        label="Code"
        name="code"
        defaultValue={detail.suggestedRecurringOpsCode}
        required
        maxLength={40}
      />
      <TextField label="Name" name="name" required maxLength={160} />
      <SelectField
        label="Category"
        name="categoryId"
        placeholder="No category"
        options={detail.categoryOptions}
      />
      <OwnerField suggestions={ownerSuggestions} />
      <MoneyField label="Opex budget" name="opexBudget" defaultValue={0} required />
      <MoneyField label="Opex carry-in" name="carryInOpex" defaultValue={0} />
      <div className="sm:col-span-2 lg:col-span-3">
        <TextAreaField label="Notes" name="notes" rows={2} />
      </div>
      <CustomFieldInputs fields={customFields} />
      <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
        <ModalCloseButton />
        <SubmitButton>Add recurring ops item</SubmitButton>
      </div>
    </Form>
  );
}

function RecurringOpsRegisterRow({
  row,
  detail,
  editable,
  correctable,
  corrected,
  customFields,
  customValues,
  timeZone,
  ownerSuggestions,
  returnTo,
}: {
  row: RecurringOpsRow;
  detail: AnnualPlanDetail;
  editable: boolean;
  correctable: boolean;
  corrected: boolean;
  customFields: readonly CustomFieldDefinition[];
  customValues?: CustomFieldValues;
  timeZone: string;
  ownerSuggestions: readonly string[];
  returnTo: string;
}) {
  const { item } = row;
  const hasCustomValues = customFields.some((field) => customValues?.[field.id] !== undefined);

  return (
    <Fragment>
      <tr>
        <Td>
          <p className="font-medium">
            {item.code} · {item.name}
          </p>
          {item.notes ? <p className="mt-1 text-slate-600">{item.notes}</p> : null}
          {corrected ? (
            <p className="mt-1">
              <Badge tone="warning">{CORRECTED_AFTER_CLOSE_LABEL}</Badge>
            </p>
          ) : null}
        </Td>
        <Td>{row.categoryName ?? '—'}</Td>
        <Td>{ownerDisplayName(item.owner)}</Td>
        <Td className="whitespace-nowrap">
          <Money value={item.opexBudget} />
        </Td>
        <Td className="whitespace-nowrap">
          <Money value={item.carryInOpex} />
        </Td>
        <Td className="whitespace-nowrap">
          <Money value={row.available} />
        </Td>
        <Td className="text-right">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Link
              href={`/plan/annual/${detail.annualPlan.id}/recurring-ops/${item.id}`}
              className="text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
            >
              Open commitments &amp; spend
            </Link>
            {editable ? (
              <>
                <Modal triggerLabel="Edit item" title="Edit item" className="max-w-2xl">
                  <RecurringOpsEditForm
                    detail={detail}
                    item={item}
                    categoryName={row.categoryName}
                    customFields={customFields}
                    customValues={customValues}
                    ownerSuggestions={ownerSuggestions}
                    returnTo={returnTo}
                  />
                </Modal>
                <ConfirmDialog
                  action={voidRecurringOpsAction}
                  triggerLabel="Void item"
                  title="Void this recurring ops item?"
                  consequence="Voiding keeps the record and its history; the item leaves the active annual plan."
                  confirmLabel="Void item"
                >
                  <HiddenField name="id" value={item.id} />
                  <HiddenField name="returnTo" value={returnTo} />
                  <ReasonField hint="Recorded in the audit trail." />
                </ConfirmDialog>
              </>
            ) : correctable ? (
              // A closed year keeps the read-only frame: the form is not in the
              // DOM until the affordance is pressed, and no void control exists
              // (ADR-0007 §1, §7).
              <Modal
                triggerLabel="Correct record"
                title="Correct recurring ops item"
                notice={CORRECTION_BANNER}
                className="max-w-2xl"
              >
                <RecurringOpsEditForm
                  detail={detail}
                  item={item}
                  categoryName={row.categoryName}
                  customFields={customFields}
                  customValues={customValues}
                  ownerSuggestions={ownerSuggestions}
                  returnTo={returnTo}
                />
              </Modal>
            ) : null}
          </div>
        </Td>
      </tr>
      {hasCustomValues ? (
        <tr>
          <Td colSpan={RECURRING_OPS_COLUMNS} className="pt-0">
            <CustomFieldsPanel fields={customFields} values={customValues} timeZone={timeZone} />
          </Td>
        </tr>
      ) : null}
    </Fragment>
  );
}

/**
 * The recurring ops edit form (W5b). The open-year page renders it inside its
 * edit modal; a closed year renders the same element inside the correction
 * modal, so the correction can never become a different form (ADR-0007 §7).
 */
function RecurringOpsEditForm({
  detail,
  item,
  categoryName,
  customFields,
  customValues,
  ownerSuggestions,
  returnTo,
}: {
  detail: AnnualPlanDetail;
  item: RecurringOpsRow['item'];
  /** The stored category name, so a category retired after the fact stays selectable. */
  categoryName: string | null;
  customFields: readonly CustomFieldDefinition[];
  customValues?: CustomFieldValues;
  ownerSuggestions: readonly string[];
  returnTo: string;
}) {
  return (
    <Form action={updateRecurringOpsAction} className="grid gap-3 sm:grid-cols-2">
      <HiddenField name="id" value={item.id} />
      <HiddenField name="returnTo" value={returnTo} />
      <TextField label="Code" name="code" defaultValue={item.code} required maxLength={40} />
      <TextField label="Name" name="name" defaultValue={item.name} required maxLength={160} />
      <SelectField
        label="Category"
        name="categoryId"
        placeholder="No category"
        options={spendCategoryOptionsForEdit(detail.categoryOptions, {
          id: item.categoryId,
          name: categoryName,
        })}
        defaultValue={item.categoryId ?? ''}
      />
      <OwnerField defaultValue={item.owner} suggestions={ownerSuggestions} />
      <MoneyField label="Opex budget" name="opexBudget" defaultValue={item.opexBudget} required />
      <MoneyField label="Opex carry-in" name="carryInOpex" defaultValue={item.carryInOpex} />
      <div className="sm:col-span-2">
        <TextAreaField label="Notes" name="notes" defaultValue={item.notes} rows={2} />
      </div>
      <CustomFieldInputs fields={customFields} values={customValues} />
      <div className="sm:col-span-2">
        <ReasonField />
      </div>
      <div className="flex justify-end gap-2 sm:col-span-2">
        <ModalCloseButton />
        <SubmitButton>Save changes</SubmitButton>
      </div>
    </Form>
  );
}
