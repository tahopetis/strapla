import Link from 'next/link';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { CustomFieldInputs, CustomFieldsPanel } from '@/components/custom-fields';
import { DEFAULT_INSTANCE_SETTINGS } from '@/domain/instance-settings';
import {
  Form,
  HiddenField,
  MoneyField,
  ReasonField,
  SelectField,
  SubmitButton,
  TextAreaField,
} from '@/components/form';
import { CorrectionDisclosure } from '@/components/plan/correction-disclosure';
import { AnnualPlanBadge, Badge, Card, EmptyState, Money } from '@/components/ui';
import { CORRECTED_AFTER_CLOSE_LABEL } from '@/domain/corrections';
import type { CustomFieldDefinition, CustomFieldValues } from '@/domain/custom-fields';
import type {
  AllocationProgramOptions,
  ProjectAllocationRow,
} from '@/server/plan/allocation-queries';
import {
  createAllocationAction,
  updateAllocationAction,
  voidAllocationAction,
} from '@/server/plan/allocation-actions';

const summaryClass = 'cursor-pointer text-sm font-medium text-slate-700';

export function ProjectAllocationsSection({
  projectId,
  rows,
  options,
  editable,
  correctable,
  correctedRecords,
  customFields,
  customValues,
  timeZone = DEFAULT_INSTANCE_SETTINGS.timeZone,
}: {
  projectId: string;
  rows: ProjectAllocationRow[];
  options: AllocationProgramOptions;
  editable: boolean;
  /** A closed originating year: each existing allocation is correctable (ADR-0007 §7). */
  correctable: boolean;
  correctedRecords: ReadonlySet<string>;
  customFields: readonly CustomFieldDefinition[];
  customValues: Map<string, CustomFieldValues>;
  /** Time zone of the instance, for date-valued custom fields. */
  timeZone?: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold tracking-tight">Annual allocations</h2>
        <Badge>{rows.length}</Badge>
      </div>
      <p className="text-sm text-slate-600">
        One allocation per active fiscal year, attached to that year&apos;s program for the same SI (BR-6).
        Remaining = allocation + carry-in − open commitments − current-year spend (ADR-0003), updated as
        commitments and spend are recorded on the allocation page.
      </p>

      {editable && options.options.length > 0 ? (
        <Card
          title="Add annual allocation"
          description="The program's available budget is budget + carry-in per component. Allocating above it is flagged, never blocked (BR-7/BR-17)."
        >
          <Form action={createAllocationAction} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <HiddenField name="projectId" value={projectId} />
            <SelectField
              label="Fiscal year program"
              name="annualProgramId"
              required
              placeholder="Select a program"
              options={options.options}
            />
            <MoneyField label="Capex allocation" name="allocationCapex" defaultValue={0} required />
            <MoneyField label="Opex allocation" name="allocationOpex" defaultValue={0} required />
            <p className="sm:col-span-2 lg:col-span-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Carry-in is not typed on an allocation: it is received through the carry-over ledger
              (a year close or a reasoned manual receipt).
            </p>
            <div className="sm:col-span-2 lg:col-span-3">
              <TextAreaField label="Notes" name="notes" rows={2} />
            </div>
            <CustomFieldInputs fields={customFields} />
            <div className="sm:col-span-2 lg:col-span-3">
              <SubmitButton>Add allocation</SubmitButton>
            </div>
          </Form>
        </Card>
      ) : null}

      {editable && options.options.length === 0 ? (
        <EmptyState>
          No eligible program left for this project: either every active fiscal year already has an
          allocation, or no annual program for this project&apos;s SI covers its years yet.
        </EmptyState>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState>No annual allocations yet.</EmptyState>
      ) : (
        <div className="space-y-4">
          {rows.map((row) => (
            <AllocationCard
              key={row.allocation.id}
              row={row}
              editable={editable}
              correctable={correctable}
              corrected={correctedRecords.has(row.allocation.id)}
              projectId={projectId}
              customFields={customFields}
              customValues={customValues.get(row.allocation.id)}
              timeZone={timeZone}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function AllocationCard({
  row,
  editable,
  correctable,
  corrected,
  projectId,
  customFields,
  customValues,
  timeZone,
}: {
  row: ProjectAllocationRow;
  editable: boolean;
  correctable: boolean;
  corrected: boolean;
  projectId: string;
  customFields: readonly CustomFieldDefinition[];
  customValues?: CustomFieldValues;
  timeZone?: string;
}) {
  const { allocation, annualPlan, program, position, effectiveCapex, effectiveOpex } = row;
  const revised =
    effectiveCapex !== allocation.allocationCapex || effectiveOpex !== allocation.allocationOpex;
  // Each allocation belongs to its own fiscal year: a closed row is corrected,
  // an open row keeps the ordinary edit (ADR-0007 §2, §7).
  const rowClosed = annualPlan.status === 'closed';
  return (
    <Card
      title={`FY${annualPlan.fiscalYear} · ${program.code} · ${program.name}`}
      description={`Allocation status: ${annualPlan.status}${revised ? ' · includes posted revisions' : ''}`}
      actions={
        <div className="flex flex-wrap gap-1">
          {corrected ? <Badge tone="warning">{CORRECTED_AFTER_CLOSE_LABEL}</Badge> : null}
          <AnnualPlanBadge annualPlanId={annualPlan.id} tone="info">
            FY{annualPlan.fiscalYear}
          </AnnualPlanBadge>
          {row.br11Capex ? <Badge tone="danger">capex spend above commitment</Badge> : null}
          {row.br11Opex ? <Badge tone="danger">opex spend above commitment</Badge> : null}
        </div>
      }
    >
      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-6">
        <div>
          <dt className="text-slate-500">Capex allocation</dt>
          <dd className="mt-1 font-medium">
            <Money value={effectiveCapex} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Capex carry-in</dt>
          <dd className="mt-1 font-medium">
            <Money value={allocation.carryInCapex} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Capex remaining</dt>
          <dd className="mt-1 font-medium">
            <Money value={position.capex} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Opex allocation</dt>
          <dd className="mt-1 font-medium">
            <Money value={effectiveOpex} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Opex carry-in</dt>
          <dd className="mt-1 font-medium">
            <Money value={allocation.carryInOpex} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Opex remaining</dt>
          <dd className="mt-1 font-medium">
            <Money value={position.opex} />
          </dd>
        </div>
      </dl>

      {allocation.notes ? <p className="mt-3 text-sm text-slate-600">{allocation.notes}</p> : null}

      <p className="mt-3 text-sm">
        <Link
          href={`/plan/projects/${projectId}/allocations/${allocation.id}`}
          className="text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
        >
          Open commitments &amp; spend
        </Link>
      </p>

      <CustomFieldsPanel fields={customFields} values={customValues} timeZone={timeZone} />

      {rowClosed && correctable ? (
        // A closed year keeps the read-only frame: one affordance reveals the
        // existing form, and the void control stays hidden (ADR-0007 §1, §7).
        <CorrectionDisclosure>
          <AllocationEditForm
            row={row}
            customFields={customFields}
            customValues={customValues}
          />
        </CorrectionDisclosure>
      ) : editable ? (
        <div className="mt-5 grid gap-6 border-t border-slate-100 pt-4 lg:grid-cols-2">
          <details>
            <summary className={summaryClass}>Edit allocation</summary>
            <AllocationEditForm
              row={row}
              customFields={customFields}
              customValues={customValues}
            />
          </details>

          <div className="flex items-start">
            <ConfirmDialog
              action={voidAllocationAction}
              triggerLabel="Void allocation"
              title="Void this project year allocation?"
              consequence="Voiding keeps the record and its history; the allocation leaves the active fiscal year."
              confirmLabel="Void allocation"
            >
              <HiddenField name="id" value={allocation.id} />
              <ReasonField hint="Recorded in the audit trail." />
            </ConfirmDialog>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

/**
 * The allocation edit form (W5b). Shared by the open-year disclosure and the
 * closed-year correction, so both always edit the same fields (ADR-0007 §7).
 */
function AllocationEditForm({
  row,
  customFields,
  customValues,
}: {
  row: ProjectAllocationRow;
  customFields: readonly CustomFieldDefinition[];
  customValues?: CustomFieldValues;
}) {
  const { allocation } = row;
  return (
    <Form action={updateAllocationAction} className="mt-4 grid gap-3 sm:grid-cols-2">
      <HiddenField name="id" value={allocation.id} />
      <MoneyField
        label="Capex allocation"
        name="allocationCapex"
        defaultValue={allocation.allocationCapex}
        required
      />
      <MoneyField
        label="Opex allocation"
        name="allocationOpex"
        defaultValue={allocation.allocationOpex}
        required
      />
      <p className="sm:col-span-2 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        Carry-in received: capex <Money value={allocation.carryInCapex} /> · opex{' '}
        <Money value={allocation.carryInOpex} /> — recorded in the carry-over ledger, not
        edited here.
      </p>
      <div className="sm:col-span-2">
        <TextAreaField label="Notes" name="notes" defaultValue={allocation.notes} rows={2} />
      </div>
      <CustomFieldInputs fields={customFields} values={customValues} />
      <div className="sm:col-span-2">
        <ReasonField />
      </div>
      <div className="sm:col-span-2">
        <SubmitButton>Save changes</SubmitButton>
      </div>
    </Form>
  );
}
