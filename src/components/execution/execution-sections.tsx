'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { CustomFieldInputs, CustomFieldsPanel } from '@/components/custom-fields';
import {
  Form,
  HiddenField,
  MoneyField,
  ReasonField,
  SelectField,
  SubmitButton,
  TextAreaField,
  TextField,
} from '@/components/form';
import { Badge, Card, EmptyState, Money, labelClass } from '@/components/ui';
import { CorrectionDisclosure } from '@/components/plan/correction-disclosure';
import { CORRECTED_AFTER_CLOSE_LABEL } from '@/domain/corrections';
import type { CustomFieldDefinition, CustomFieldValues } from '@/domain/custom-fields';
import { spendCategoryOptionsForEdit } from '@/domain/spend-categories';
import { formatDate } from '@/lib/format';
import { useInstanceSettings } from '@/components/settings-provider';
import type { CommitmentRow, SettlementOption, SpendRow } from '@/server/plan/execution-queries';
import {
  createCommitmentAction,
  createSpendAction,
  updateCommitmentAction,
  updateSpendAction,
  voidCommitmentAction,
  voidSpendAction,
} from '@/server/plan/execution-actions';
import { SettlementInput } from './settlement-input';

const summaryClass = 'cursor-pointer text-sm font-medium text-slate-700';

/**
 * The two agreed post-close treatment labels (ADR-0003 §4a, issue #98). The
 * closed year is named when the transaction settles exactly one closed year.
 */
function postCloseTreatmentOptions(
  currentFiscalYear: number,
  closedFiscalYears: readonly number[],
): Array<{ value: string; label: string }> {
  const closedLabel =
    closedFiscalYears.length === 1
      ? `Charge to the closed year (FY${closedFiscalYears[0]}) — reserve`
      : 'Charge to the closed year — reserve';
  return [
    { value: 'charge_current_year', label: `Charge to the current year (FY${currentFiscalYear})` },
    { value: 'charge_closed_year_reserve', label: closedLabel },
  ];
}

/** A settlement amount typed as a positive whole-Rupiah figure (dots ignored). */
function hasSettlementAmount(value: string): boolean {
  const digits = value.trim().replaceAll('.', '');
  return digits !== '' && Number(digits) > 0;
}

/**
 * The settlement rows plus the post-close treatment control (#98). The control
 * only appears when a typed settlement targets a commitment whose annual plan
 * is closed; it defaults to charging the current year. It is a client component
 * because it reacts to the amounts typed into the uncontrolled settlement rows,
 * including the values echoed back after a refused submission.
 */
function SettlementFields({
  options,
  fiscalYear,
}: {
  options: SettlementOption[];
  fiscalYear: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const closedCommitmentIds = useMemo(
    () => options.filter((option) => option.closedYear).map((option) => option.commitmentId),
    [options],
  );
  const closedFiscalYears = useMemo(
    () =>
      Array.from(
        new Set(options.filter((option) => option.closedYear).map((option) => option.fiscalYear)),
      ).sort((left, right) => left - right),
    [options],
  );
  const [closedYearInPlay, setClosedYearInPlay] = useState(false);

  const syncClosedYearInPlay = useCallback(() => {
    const container = containerRef.current;
    if (!container || closedCommitmentIds.length === 0) {
      setClosedYearInPlay(false);
      return;
    }
    const inPlay = closedCommitmentIds.some((commitmentId) => {
      const input = container.querySelector<HTMLInputElement>(
        `input[name="settle_${commitmentId}"]`,
      );
      return Boolean(input && hasSettlementAmount(input.value));
    });
    setClosedYearInPlay(inPlay);
  }, [closedCommitmentIds]);

  useEffect(() => {
    syncClosedYearInPlay();
  }, [syncClosedYearInPlay]);

  return (
    <div
      ref={containerRef}
      onInput={syncClosedYearInPlay}
      className="sm:col-span-2 lg:col-span-3 rounded border border-slate-200 bg-slate-50 p-3"
    >
      <p className="text-sm font-medium text-slate-700">Settle open commitments (optional)</p>
      <p className="mt-1 text-xs text-slate-500">
        Leave blank for none. A settlement of an earlier-year commitment is cross-year and stays out
        of this year&apos;s remaining, unless the commitment&apos;s year is closed and you charge its
        portion to FY{fiscalYear} below.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {options.map((option) => (
          <SettlementInput
            key={option.commitmentId}
            name={`settle_${option.commitmentId}`}
            label={option.label}
          />
        ))}
      </div>
      {closedYearInPlay ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Post-close settlement treatment"
            name="postCloseTreatment"
            defaultValue="charge_current_year"
            options={postCloseTreatmentOptions(fiscalYear, closedFiscalYears)}
            hint="Closed-year settlement only. Open-year commitments always count in the current year."
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * Whether the panel will render anything. `CustomFieldsPanel` hides itself for a
 * record with no values; the table asks first so it does not leave an empty
 * full-width row behind (#71).
 */
function hasRecordedCustomFields(
  fields: readonly CustomFieldDefinition[],
  values?: CustomFieldValues,
): boolean {
  return fields.some((field) => values?.[field.id] !== undefined);
}

function statusTone(status: CommitmentRow['status']): 'neutral' | 'info' | 'success' {
  if (status === 'settled') return 'success';
  if (status === 'partially_settled') return 'info';
  return 'neutral';
}

export function FundingSummaryCard({
  title,
  description,
  totals,
  allocationCapex,
  allocationOpex,
  carryInCapex,
  carryInOpex,
  allowCapex,
}: {
  title: string;
  description: string;
  totals: import('@/server/plan/execution-queries').FundingTotals;
  allocationCapex: number;
  allocationOpex: number;
  carryInCapex: number;
  carryInOpex: number;
  allowCapex: boolean;
}) {
  return (
    <Card
      title={title}
      description={description}
      actions={
        <div className="flex flex-wrap gap-1">
          {totals.br11Capex ? <Badge tone="danger">capex spend above commitment (BR-11)</Badge> : null}
          {totals.br11Opex ? <Badge tone="danger">opex spend above commitment (BR-11)</Badge> : null}
        </div>
      }
    >
      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        {allowCapex ? (
          <>
            <div>
              <dt className="text-slate-500">Capex allocation + carry-in</dt>
              <dd className="mt-1 font-medium">
                <Money value={allocationCapex + carryInCapex} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Capex commitments (open)</dt>
              <dd className="mt-1 font-medium">
                <Money value={totals.fiscalYearCommitmentsCapex} /> (open{' '}
                <Money value={totals.openCommitmentsCapex} />)
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Capex spend this year</dt>
              <dd className="mt-1 font-medium">
                <Money value={totals.currentYearSpendCapex} />
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Capex remaining</dt>
              <dd className="mt-1 font-medium">
                <Money value={totals.remainingCapex} />
              </dd>
            </div>
          </>
        ) : null}
        <div>
          <dt className="text-slate-500">Opex allocation + carry-in</dt>
          <dd className="mt-1 font-medium">
            <Money value={allocationOpex + carryInOpex} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Opex commitments (open)</dt>
          <dd className="mt-1 font-medium">
            <Money value={totals.fiscalYearCommitmentsOpex} /> (open{' '}
            <Money value={totals.openCommitmentsOpex} />)
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Opex spend this year</dt>
          <dd className="mt-1 font-medium">
            <Money value={totals.currentYearSpendOpex} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Opex remaining</dt>
          <dd className="mt-1 font-medium">
            <Money value={totals.remainingOpex} />
          </dd>
        </div>
        {totals.priorYearOpeningCapex + totals.priorYearOpeningOpex > 0 ? (
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-slate-500">Prior-year opening payments (excluded from remaining)</dt>
            <dd className="mt-1 font-medium">
              capex <Money value={totals.priorYearOpeningCapex} /> · opex{' '}
              <Money value={totals.priorYearOpeningOpex} />
            </dd>
          </div>
        ) : null}
      </dl>
      <p className="mt-4 text-xs text-slate-500">
        Remaining = allocation + carry-in − open commitments − current-year spend, per component
        (ADR-0003 §3). Cross-year settlement portions and prior-year opening payments do not reduce the
        current year; a closed-year portion is either charged to the current year (counts as
        current-year spend) or reserved in its closed year, chosen per transaction. BR-11 warns when
        current-year spend exceeds the year&apos;s commitments.
      </p>
    </Card>
  );
}

export function CommitmentsSection({
  parentKind,
  parentId,
  rows,
  editable,
  correctable,
  correctedRecords,
  allowCapex,
  today,
  customFields,
  customValues,
}: {
  parentKind: 'allocation' | 'recurring';
  parentId: string;
  rows: CommitmentRow[];
  editable: boolean;
  /**
   * A closed year: an existing commitment keeps its update form, behind the
   * explicit correction affordance. Creates and voids stay closed (ADR-0007 §1,
   * §7); a spend entry on the same page stays read-only.
   */
  correctable: boolean;
  correctedRecords: ReadonlySet<string>;
  allowCapex: boolean;
  today: string;
  customFields: readonly CustomFieldDefinition[];
  customValues: Map<string, CustomFieldValues>;
}) {
  const settings = useInstanceSettings();
  const parentField =
    parentKind === 'allocation' ? 'allocationId' : 'recurringOpsItemId';
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold tracking-tight">Commitments</h2>
        <Badge>{rows.length}</Badge>
      </div>
      <p className="text-sm text-slate-600">
        Purchase orders and contract milestones. A commitment is open until spend settles it; open
        commitments reduce the available budget but are not carry-over (charter §6.7).
      </p>

      {editable ? (
        <Card title="Record commitment" description="Commitments are fiscal-year money for this parent.">
          <Form action={createCommitmentAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <HiddenField name={parentField} value={parentId} />
            <SelectField
              label="Component"
              name="component"
              required
              options={
                allowCapex
                  ? [
                      { value: 'capex', label: 'Capex' },
                      { value: 'opex', label: 'Opex' },
                    ]
                  : [{ value: 'opex', label: 'Opex' }]
              }
            />
            <MoneyField label="Commitment amount" name="amount" required />
            <TextField label="Commitment date" name="commitmentDate" type="date" defaultValue={today} required />
            <TextField label="Reference" name="reference" maxLength={120} placeholder="PO number or milestone" />
            <div className="sm:col-span-2">
              <TextAreaField label="Description" name="description" rows={2} />
            </div>
            <CustomFieldInputs fields={customFields} />
            <div className="sm:col-span-2 lg:col-span-3">
              <SubmitButton>Add commitment</SubmitButton>
            </div>
          </Form>
        </Card>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState>No commitments recorded yet.</EmptyState>
      ) : (
        <Card title="Commitment entries">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-4">Component</th>
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Reference</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Settled</th>
                  <th className="py-2 pr-4">Open</th>
                  <th className="py-2 pr-4">Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <Fragment key={row.commitment.id}>
                    <tr>
                      <td className="py-3 pr-4 uppercase">{row.commitment.component}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">{formatDate(row.commitment.commitmentDate, settings.timeZone)}</td>
                      <td className="py-3 pr-4">
                        <p>{row.commitment.reference ?? '—'}</p>
                        {row.commitment.description ? (
                          <p className="text-xs text-slate-500">{row.commitment.description}</p>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <Money value={row.commitment.amount} />
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <Money value={row.settledAmount} />
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <Money value={row.openAmount} />
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={statusTone(row.status)}>{row.status.replace('_', ' ')}</Badge>
                          {correctedRecords.has(row.commitment.id) ? (
                            <Badge tone="warning">{CORRECTED_AFTER_CLOSE_LABEL}</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="py-3">
                        {editable ? (
                          <details>
                            <summary className={summaryClass}>Manage</summary>
                            <div className="mt-3 grid gap-4 lg:grid-cols-2">
                              <CommitmentEditForm
                                row={row}
                                allowCapex={allowCapex}
                                customFields={customFields}
                                customFieldValues={customValues.get(row.commitment.id)}
                              />
                              <div className="flex items-start">
                                <ConfirmDialog
                                  action={voidCommitmentAction}
                                  triggerLabel="Void commitment"
                                  title="Void this commitment?"
                                  consequence="Voiding keeps the record and its history but takes it out of the open commitments; a commitment with settlements cannot be voided."
                                  confirmLabel="Void commitment"
                                >
                                  <HiddenField name="id" value={row.commitment.id} />
                                  <ReasonField hint="Recorded in the audit trail." />
                                </ConfirmDialog>
                              </div>
                            </div>
                          </details>
                        ) : correctable ? (
                          // A closed year keeps the read-only frame: the update
                          // form is revealed by the affordance and the void
                          // control stays hidden (ADR-0007 §1, §7).
                          <CorrectionDisclosure className="mt-2">
                            <CommitmentEditForm
                              row={row}
                              allowCapex={allowCapex}
                              customFields={customFields}
                              customFieldValues={customValues.get(row.commitment.id)}
                            />
                          </CorrectionDisclosure>
                        ) : (
                          <span className="text-xs text-slate-500">read-only</span>
                        )}
                      </td>
                    </tr>
                    {hasRecordedCustomFields(
                      customFields,
                      customValues.get(row.commitment.id),
                    ) ? (
                      <tr>
                        <td colSpan={8} className="pb-3">
                          <CustomFieldsPanel
                            fields={customFields}
                            values={customValues.get(row.commitment.id)}
                          timeZone={settings.timeZone} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

/**
 * The commitment update form (W5b). Shared by the open-year Manage disclosure
 * and the closed-year correction affordance, so a correction edits exactly the
 * same fields (ADR-0007 §7).
 */
function CommitmentEditForm({
  row,
  allowCapex,
  customFields,
  customFieldValues,
}: {
  row: CommitmentRow;
  allowCapex: boolean;
  customFields: readonly CustomFieldDefinition[];
  customFieldValues?: CustomFieldValues;
}) {
  return (
    <Form action={updateCommitmentAction} className="grid gap-2">
      <HiddenField name="id" value={row.commitment.id} />
      <SelectField
        label="Component"
        name="component"
        options={
          allowCapex
            ? [
                { value: 'capex', label: 'Capex' },
                { value: 'opex', label: 'Opex' },
              ]
            : [{ value: 'opex', label: 'Opex' }]
        }
        defaultValue={row.commitment.component}
      />
      <MoneyField
        label="Amount"
        name="amount"
        defaultValue={row.commitment.amount}
        required
      />
      <TextField
        label="Commitment date"
        name="commitmentDate"
        type="date"
        defaultValue={row.commitment.commitmentDate}
        required
      />
      <TextField label="Reference" name="reference" defaultValue={row.commitment.reference} />
      <TextAreaField
        label="Description"
        name="description"
        defaultValue={row.commitment.description}
        rows={2}
      />
      <CustomFieldInputs fields={customFields} values={customFieldValues} />
      <ReasonField />
      <div>
        <SubmitButton>Save commitment</SubmitButton>
      </div>
    </Form>
  );
}

export function SpendSection({
  parentKind,
  parentId,
  rows,
  settlementOptions,
  categoryOptions,
  editable,
  allowCapex,
  today,
  fiscalYear,
  customFields,
  customValues,
}: {
  parentKind: 'allocation' | 'recurring';
  parentId: string;
  rows: SpendRow[];
  settlementOptions: SettlementOption[];
  categoryOptions: Array<{ value: string; label: string }>;
  editable: boolean;
  allowCapex: boolean;
  today: string;
  fiscalYear: number;
  customFields: readonly CustomFieldDefinition[];
  customValues: Map<string, CustomFieldValues>;
}) {
  const settings = useInstanceSettings();
  const parentField = parentKind === 'allocation' ? 'allocationId' : 'recurringOpsItemId';
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold tracking-tight">Spend entries</h2>
        <Badge>{rows.length}</Badge>
      </div>
      <p className="text-sm text-slate-600">
        Actual spending (invoices recorded). A spend entry can settle open commitments; settling a
        commitment from an earlier fiscal year is a cross-year settlement and does not reduce this
        year&apos;s remaining — unless the commitment&apos;s year is closed and you charge the
        closed-year portion to the current year. Payments of commitments made before Strapla are
        marked as prior-year opening.
      </p>

      {editable ? (
        <Card title="Record spend" description="Optionally settle open commitments with this payment.">
          <Form action={createSpendAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <HiddenField name={parentField} value={parentId} />
            <SelectField
              label="Component"
              name="component"
              required
              options={
                allowCapex
                  ? [
                      { value: 'capex', label: 'Capex' },
                      { value: 'opex', label: 'Opex' },
                    ]
                  : [{ value: 'opex', label: 'Opex' }]
              }
            />
            <MoneyField label="Spend amount" name="amount" required />
            <TextField label="Spent on" name="spentOn" type="date" defaultValue={today} required />
            <SelectField
              label="Category"
              name="categoryId"
              placeholder="No category"
              options={categoryOptions}
            />
            <TextField label="Vendor" name="vendor" maxLength={160} />
            <TextField label="Invoice / reference" name="reference" maxLength={120} />
            <div className="sm:col-span-2">
              <TextAreaField label="Description" name="description" rows={2} />
            </div>
            <SelectField
              label="Settlement classification"
              name="settlementKind"
              required
              options={[
                { value: 'current', label: 'Current-year spend (may settle commitments)' },
                {
                  value: 'prior_year_opening',
                  label: 'Pays a commitment made before Strapla (opening balance)',
                },
              ]}
            />
            {settlementOptions.length > 0 ? (
              <SettlementFields options={settlementOptions} fiscalYear={fiscalYear} />
            ) : null}
            <CustomFieldInputs fields={customFields} />
            <div className="sm:col-span-2 lg:col-span-3">
              <SubmitButton>Record spend</SubmitButton>
            </div>
          </Form>
        </Card>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState>No spend entries recorded yet.</EmptyState>
      ) : (
        <Card title="Spend entries">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Component</th>
                  <th className="py-2 pr-4">Vendor / reference</th>
                  <th className="py-2 pr-4">Amount</th>
                  <th className="py-2 pr-4">Classification</th>
                  <th className="py-2 pr-4">Settlements</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <Fragment key={row.spend.id}>
                    <tr>
                      <td className="py-3 pr-4 whitespace-nowrap">{formatDate(row.spend.spentOn, settings.timeZone)}</td>
                      <td className="py-3 pr-4 uppercase">{row.spend.component}</td>
                      <td className="py-3 pr-4">
                        <p>{row.spend.vendor ?? '—'}</p>
                        <p className="text-xs text-slate-500">
                          {row.spend.reference ?? row.categoryName ?? ''}
                        </p>
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <Money value={row.spend.amount} />
                      </td>
                      <td className="py-3 pr-4">
                        {row.spend.settlementKind === 'prior_year_opening' ? (
                          <Badge tone="info">prior-year opening</Badge>
                        ) : row.spend.postCloseTreatment === 'charge_closed_year_reserve' &&
                          row.closedYearSettled > 0 ? (
                          <div className="space-y-1">
                            <Badge tone="info">closed-year reserve</Badge>
                            {row.crossYearSettled > row.closedYearSettled ? (
                              <Badge tone="warning">cross-year settlement</Badge>
                            ) : null}
                          </div>
                        ) : row.spend.postCloseTreatment === 'charge_current_year' &&
                          row.closedYearSettled > 0 ? (
                          <div className="space-y-1">
                            <Badge tone="warning">closed-year charged to current year</Badge>
                            {row.crossYearSettled > row.closedYearSettled ? (
                              <Badge tone="warning">cross-year settlement</Badge>
                            ) : null}
                          </div>
                        ) : row.crossYearSettled > 0 ? (
                          <Badge tone="warning">cross-year settlement</Badge>
                        ) : (
                          <Badge tone="neutral">current year</Badge>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        {row.settlementLinks.length === 0 ? (
                          <span className="text-xs text-slate-500">none</span>
                        ) : (
                          <ul className="space-y-1 text-xs text-slate-600">
                            {row.settlementLinks.map((link) => (
                              <li key={link.commitmentId}>
                                <Money value={link.amount} /> · FY{link.commitmentFiscalYear}
                                {link.closedYear
                                  ? ' (closed year)'
                                  : link.commitmentFiscalYear < fiscalYear
                                    ? ' (cross-year)'
                                    : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="py-3">
                        {editable ? (
                          <details>
                            <summary className={summaryClass}>Manage</summary>
                            <div className="mt-3 grid gap-4 lg:grid-cols-2">
                              <Form action={updateSpendAction} className="grid gap-2">
                                <HiddenField name="id" value={row.spend.id} />
                                {row.settlementLinks.length === 0 ? (
                                  <SelectField
                                    label="Component"
                                    name="component"
                                    options={
                                      allowCapex
                                        ? [
                                            { value: 'capex', label: 'Capex' },
                                            { value: 'opex', label: 'Opex' },
                                          ]
                                        : [{ value: 'opex', label: 'Opex' }]
                                    }
                                    defaultValue={row.spend.component}
                                  />
                                ) : (
                                  <div>
                                    <span className={labelClass}>Component</span>
                                    <p className="mt-1 text-sm uppercase text-slate-700">
                                      {row.spend.component}
                                    </p>
                                    <p className="mt-1 text-xs text-slate-500">
                                      Component is fixed once the spend has settlements; void and
                                      re-enter to change it.
                                    </p>
                                    <HiddenField name="component" value={row.spend.component} />
                                  </div>
                                )}
                                <MoneyField
                                  label="Amount"
                                  name="amount"
                                  defaultValue={row.spend.amount}
                                  required
                                />
                                <TextField
                                  label="Spent on"
                                  name="spentOn"
                                  type="date"
                                  defaultValue={row.spend.spentOn}
                                  required
                                />
                                <SelectField
                                  label="Category"
                                  name="categoryId"
                                  placeholder="No category"
                                  options={spendCategoryOptionsForEdit(categoryOptions, {
                                    id: row.spend.categoryId,
                                    name: row.categoryName,
                                  })}
                                  defaultValue={row.spend.categoryId ?? ''}
                                />
                                <TextField label="Vendor" name="vendor" defaultValue={row.spend.vendor} />
                                <TextField
                                  label="Invoice / reference"
                                  name="reference"
                                  defaultValue={row.spend.reference}
                                />
                                <TextAreaField
                                  label="Description"
                                  name="description"
                                  defaultValue={row.spend.description}
                                  rows={2}
                                />
                                <SelectField
                                  label="Settlement classification"
                                  name="settlementKind"
                                  options={[
                                    { value: 'current', label: 'Current-year spend' },
                                    {
                                      value: 'prior_year_opening',
                                      label: 'Prior-year opening payment',
                                    },
                                  ]}
                                  defaultValue={row.spend.settlementKind}
                                />
                                {row.closedYearSettled > 0 ? (
                                  <SelectField
                                    label="Post-close settlement treatment"
                                    name="postCloseTreatment"
                                    options={postCloseTreatmentOptions(
                                      fiscalYear,
                                      Array.from(
                                        new Set(
                                          row.settlementLinks
                                            .filter((link) => link.closedYear)
                                            .map((link) => link.commitmentFiscalYear),
                                        ),
                                      ).sort((left, right) => left - right),
                                    )}
                                    defaultValue={
                                      row.spend.postCloseTreatment ?? 'charge_current_year'
                                    }
                                    hint="Fixed once the spend has settlements; void and re-enter to change it."
                                  />
                                ) : null}
                                <CustomFieldInputs
                                  fields={customFields}
                                  values={customValues.get(row.spend.id)}
                                />
                                <ReasonField hint="Settlement links and the post-close treatment are fixed after creation; void and re-enter to change them." />
                                <div>
                                  <SubmitButton>Save spend</SubmitButton>
                                </div>
                              </Form>
                              <div className="flex items-start">
                                <ConfirmDialog
                                  action={voidSpendAction}
                                  triggerLabel="Void spend"
                                  title="Void this spend entry?"
                                  consequence="Voiding keeps the record and its history but releases any commitment it settled, so those commitments become open again."
                                  confirmLabel="Void spend"
                                >
                                  <HiddenField name="id" value={row.spend.id} />
                                  <ReasonField hint="Recorded in the audit trail." />
                                </ConfirmDialog>
                              </div>
                            </div>
                          </details>
                        ) : (
                          <span className="text-xs text-slate-500">read-only</span>
                        )}
                      </td>
                    </tr>
                    {hasRecordedCustomFields(customFields, customValues.get(row.spend.id)) ? (
                      <tr>
                        <td colSpan={7} className="pb-3">
                          <CustomFieldsPanel
                            fields={customFields}
                            values={customValues.get(row.spend.id)}
                          timeZone={settings.timeZone} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
