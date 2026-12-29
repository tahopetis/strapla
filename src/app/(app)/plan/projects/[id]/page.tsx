import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { CustomFieldInputs, CustomFieldsPanel } from '@/components/custom-fields';
import {
  Form,
  HiddenField,
  MoneyField,
  OwnerField,
  ReasonField,
  SubmitButton,
  TextAreaField,
  TextField,
} from '@/components/form';
import { EntityHistory } from '@/components/entity-history';
import { PlanNav } from '@/components/plan-nav';
import { CorrectionDisclosure } from '@/components/plan/correction-disclosure';
import { ProjectAllocationsSection } from '@/components/plan/project-allocations';
import { Badge, Card, Flash, Money, PageHeader } from '@/components/ui';
import { CORRECTED_AFTER_CLOSE_LABEL } from '@/domain/corrections';
import type { CustomFieldDefinition, CustomFieldValues } from '@/domain/custom-fields';
import { formatDate } from '@/lib/format';
import { isRecordId } from '@/lib/record-id';
import type { ProjectDetail } from '@/server/plan/project-queries';
import { getProjectDetail } from '@/server/plan/project-queries';
import { listAllocationProgramOptions, listProjectAllocations } from '@/server/plan/allocation-queries';
import { loadCorrectionMarkers } from '@/server/plan/correction-queries';
import { listEntityHistory } from '@/server/admin/queries';
import { listCustomFieldDefinitions, readCustomFieldValues, readCustomFieldValuesMap } from '@/server/custom-fields/data';
import { listOwnerSuggestions } from '@/server/plan/owner-queries';
import {
  cancelProjectAction,
  saveIjinPrinsipAction,
  updateProjectAction,
} from '@/server/plan/project-actions';
import { getInstanceSettings } from '@/server/settings/instance';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Project' };

const summaryClass = 'cursor-pointer text-sm font-medium text-slate-700';

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { id } = await params;
  if (!isRecordId(id)) notFound();
  const settings = await getInstanceSettings();
  const { error, message } = await searchParams;
  const detail = await getProjectDetail(id);
  if (!detail) notFound();

  const editable =
    detail.project.status !== 'cancelled' &&
    detail.strategicPlan.status !== 'archived' &&
    detail.annualPlan.status !== 'closed';
  // Correction mode (ADR-0007 §7): the project and its recorded ijin prinsip are
  // correctable when the originating fiscal year is closed, unless the project
  // was cancelled or the strategic plan archived. Allocations decide per row:
  // each one belongs to its own annual plan.
  const correctable =
    detail.strategicPlan.status !== 'archived' &&
    detail.project.status !== 'cancelled' &&
    detail.annualPlan.status === 'closed';
  const allocationsCorrectable =
    detail.strategicPlan.status !== 'archived' && detail.project.status !== 'cancelled';

  const correctionMarkers =
    detail.annualPlan.status === 'closed'
      ? await loadCorrectionMarkers(detail.strategicPlan.id)
      : null;
  const correctedRecords = correctionMarkers?.corrected ?? new Set<string>();

  const [allocations, allocationOptions, history, projectFields, projectValues, ijinFields, ijinValues, ownerSuggestions] = await Promise.all([
    listProjectAllocations(detail.project.id),
    listAllocationProgramOptions(detail.project.id),
    listEntityHistory('project', detail.project.id, 10),
    listCustomFieldDefinitions('project'),
    readCustomFieldValues('project', detail.project.id),
    listCustomFieldDefinitions('ijin_prinsip'),
    detail.ijin
      ? readCustomFieldValues('ijin_prinsip', detail.ijin.id)
      : Promise.resolve<CustomFieldValues>({}),
    listOwnerSuggestions(detail.strategicPlan.id),
  ]);

  const [allocationFields, allocationValues] = await Promise.all([
    listCustomFieldDefinitions('project_year_allocation'),
    readCustomFieldValuesMap(
      'project_year_allocation',
      allocations.map((row) => row.allocation.id),
    ),
  ]);

  return (
    <div>
      <PageHeader
        title={`${detail.project.code} · ${detail.project.name}`}
        description={`${detail.program.code} · ${detail.siCode} · ${detail.siName}`}
        actions={
          <Link href="/plan/projects" className="text-sm text-slate-600 hover:text-slate-900">
            ← All projects
          </Link>
        }
      />
      <PlanNav />
      <Flash error={error} message={message} />

      <div className="space-y-6">
        <Card
          title="Project"
          actions={
            <div className="flex flex-wrap gap-2">
              {correctedRecords.has(detail.project.id) ? (
                <Badge tone="warning">{CORRECTED_AFTER_CLOSE_LABEL}</Badge>
              ) : null}
              {detail.project.status === 'cancelled' ? (
                <Badge tone="danger">cancelled</Badge>
              ) : (
                <Badge tone="success">active</Badge>
              )}
            </div>
          }
        >
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-slate-500">Originating program</dt>
              <dd className="mt-1 font-medium">
                {detail.program.code} (FY{detail.annualPlan.fiscalYear})
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Strategic initiative</dt>
              <dd className="mt-1 font-medium">{detail.siCode} · {detail.siName}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Fiscal years</dt>
              <dd className="mt-1 font-medium">
                {detail.project.startFiscalYear}–{detail.project.endFiscalYear}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Owner</dt>
              <dd className="mt-1 font-medium">{detail.project.owner ?? '—'}</dd>
            </div>
            {detail.project.externalReference ? (
              <div>
                <dt className="text-slate-500">External reference</dt>
                <dd className="mt-1 font-medium">{detail.project.externalReference}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-slate-500">Status</dt>
              <dd className="mt-1 font-medium capitalize">{detail.project.status}</dd>
            </div>
          </dl>
          {detail.project.description ? (
            <p className="mt-4 text-sm text-slate-600">{detail.project.description}</p>
          ) : null}
          {detail.project.cancelledReason ? (
            <p className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              Cancelled: {detail.project.cancelledReason}
            </p>
          ) : null}
          <CustomFieldsPanel fields={projectFields} values={projectValues} timeZone={settings.timeZone} />
        </Card>

        <PricingCard
          detail={detail}
          editable={editable}
          correctable={correctable}
          corrected={correctedRecords.has(detail.project.id)}
          customFields={projectFields}
          customValues={projectValues}
          ownerSuggestions={ownerSuggestions}
        />
        <IjinPrinsipCard
          detail={detail}
          editable={editable}
          correctable={correctable}
          corrected={detail.ijin ? correctedRecords.has(detail.ijin.id) : false}
          customFields={ijinFields}
          customValues={ijinValues}
          timeZone={settings.timeZone}
        />

        <ProjectAllocationsSection
          timeZone={settings.timeZone}
          projectId={detail.project.id}
          rows={allocations}
          options={allocationOptions}
          editable={editable}
          correctable={allocationsCorrectable}
          correctedRecords={correctedRecords}
          customFields={allocationFields}
          customValues={allocationValues}
        />

        <EntityHistory entries={history} timeZone={settings.timeZone} />

        {editable ? (
          <Card title="Cancel project" description="Cancellation keeps the record and its history; nothing is deleted.">
            <ConfirmDialog
              action={cancelProjectAction}
              triggerLabel="Cancel project"
              title="Cancel this project?"
              consequence="Cancelling keeps the record and its history; nothing is deleted."
              confirmLabel="Cancel project"
            >
              <HiddenField name="id" value={detail.project.id} />
              <ReasonField hint="Recorded in the audit trail." />
            </ConfirmDialog>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function PricingCard({
  detail,
  editable,
  correctable,
  corrected,
  customFields,
  customValues,
  ownerSuggestions,
}: {
  detail: ProjectDetail;
  editable: boolean;
  correctable: boolean;
  corrected: boolean;
  customFields: readonly CustomFieldDefinition[];
  customValues?: CustomFieldValues;
  ownerSuggestions: readonly string[];
}) {
  const { project } = detail;
  const approved = detail.ijin?.approvedAmount ?? null;
  return (
    <Card
      title="Full-life figures and pricing chain"
      description="Allocated budget, approved budget (ijin prinsip), submitted price and final deal price — the contract value."
      actions={
        <div className="flex flex-wrap gap-1">
          {corrected ? <Badge tone="warning">{CORRECTED_AFTER_CLOSE_LABEL}</Badge> : null}
          {detail.fundingFlags.map((flag) => (
            <Badge key={flag.code} tone={flagTone(flag.code)}>
              {flagLabel(flag.code)}
            </Badge>
          ))}
        </div>
      }
    >
      <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-slate-500">Allocated (full life)</dt>
          <dd className="mt-1 font-medium">
            <Money value={project.allocatedBudgetFullLife} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Approved (ijin prinsip)</dt>
          <dd className="mt-1 font-medium">
            <Money value={approved} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Submitted price</dt>
          <dd className="mt-1 font-medium">
            <Money value={project.submittedPrice} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Final deal price (contract value)</dt>
          <dd className="mt-1 font-medium">
            <Money value={project.finalDealPrice} />
          </dd>
        </div>
      </dl>

      <dl className="mt-4 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-slate-500">Opening allocated</dt>
          <dd className="mt-1 font-medium">
            <Money value={project.openingAllocated} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Opening open commitments</dt>
          <dd className="mt-1 font-medium">
            <Money value={project.openingCommitted} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Opening actual spend</dt>
          <dd className="mt-1 font-medium">
            <Money value={project.openingSpent} />
          </dd>
        </div>
      </dl>

      <dl className="mt-4 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-slate-500">Lifetime commitments (opening + in-app)</dt>
          <dd className="mt-1 font-medium">
            <Money value={detail.lifetimeCommitments} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Total annual allocations</dt>
          <dd className="mt-1 font-medium">
            <Money value={detail.totalAllocated} />
          </dd>
        </div>
        <div>
          <dt className="text-slate-500">Full-life allocated budget</dt>
          <dd className="mt-1 font-medium">
            <Money value={detail.project.allocatedBudgetFullLife} />
          </dd>
        </div>
      </dl>

      {editable ? (
        <details className="mt-5 border-t border-slate-100 pt-4">
          <summary className={summaryClass}>Edit project</summary>
          <ProjectEditForm
            project={project}
            customFields={customFields}
            customValues={customValues}
            ownerSuggestions={ownerSuggestions}
          />
        </details>
      ) : correctable ? (
        // A closed year keeps the read-only frame: the same form is revealed by
        // the affordance, and no cancel control is rendered (ADR-0007 §1, §7).
        <CorrectionDisclosure>
          <ProjectEditForm
            project={project}
            customFields={customFields}
            customValues={customValues}
            ownerSuggestions={ownerSuggestions}
          />
        </CorrectionDisclosure>
      ) : null}
    </Card>
  );
}

/**
 * The project edit form (W5b). Shared by the open-year disclosure and the
 * closed-year correction, so both always edit the same fields (ADR-0007 §7).
 */
function ProjectEditForm({
  project,
  customFields,
  customValues,
  ownerSuggestions,
}: {
  project: ProjectDetail['project'];
  customFields: readonly CustomFieldDefinition[];
  customValues?: CustomFieldValues;
  ownerSuggestions: readonly string[];
}) {
  return (
    <Form action={updateProjectAction} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <HiddenField name="id" value={project.id} />
      <TextField label="Code" name="code" defaultValue={project.code} required maxLength={40} />
      <TextField label="Name" name="name" defaultValue={project.name} required maxLength={160} />
      <OwnerField defaultValue={project.owner} suggestions={ownerSuggestions} />
      <TextField
        label="External reference"
        name="externalReference"
        defaultValue={project.externalReference}
        maxLength={120}
      />
      <TextField
        label="Start fiscal year"
        name="startFiscalYear"
        defaultValue={String(project.startFiscalYear)}
        required
        maxLength={4}
      />
      <TextField
        label="End fiscal year"
        name="endFiscalYear"
        defaultValue={String(project.endFiscalYear)}
        required
        maxLength={4}
      />
      <MoneyField
        label="Full-life allocated budget"
        name="allocatedBudgetFullLife"
        defaultValue={project.allocatedBudgetFullLife}
        required
      />
      <MoneyField label="Submitted price" name="submittedPrice" defaultValue={project.submittedPrice} />
      <MoneyField label="Final deal price" name="finalDealPrice" defaultValue={project.finalDealPrice} />
      <MoneyField label="Opening allocated" name="openingAllocated" defaultValue={project.openingAllocated} />
      <MoneyField
        label="Opening open commitments"
        name="openingCommitted"
        defaultValue={project.openingCommitted}
      />
      <MoneyField label="Opening actual spend" name="openingSpent" defaultValue={project.openingSpent} />
      <div className="sm:col-span-2 lg:col-span-3">
        <TextAreaField label="Description" name="description" defaultValue={project.description} rows={2} />
      </div>
      <CustomFieldInputs fields={customFields} values={customValues} />
      <div className="sm:col-span-2 lg:col-span-3">
        <ReasonField />
      </div>
      <div className="sm:col-span-2 lg:col-span-3">
        <SubmitButton>Save changes</SubmitButton>
      </div>
    </Form>
  );
}

function IjinPrinsipCard({
  detail,
  editable,
  correctable,
  corrected,
  customFields,
  customValues,
  timeZone,
}: {
  detail: ProjectDetail;
  editable: boolean;
  correctable: boolean;
  corrected: boolean;
  customFields: readonly CustomFieldDefinition[];
  customValues: CustomFieldValues;
  timeZone: string;
}) {
  const ijin = detail.ijin;
  return (
    <Card
      title="Ijin prinsip"
      description="The directors' in-principle approval: one record per project, full-life approved amount, with a link to the document."
      actions={
        <div className="flex flex-wrap gap-1">
          {corrected ? <Badge tone="warning">{CORRECTED_AFTER_CLOSE_LABEL}</Badge> : null}
          {ijin ? <Badge tone="success">recorded</Badge> : <Badge tone="warning">not recorded</Badge>}
        </div>
      }
    >
      {ijin ? (
        <dl className="mb-5 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-slate-500">Document number</dt>
            <dd className="mt-1 font-medium">{ijin.documentNumber ?? '—'}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Document date</dt>
            <dd className="mt-1 font-medium">
              {ijin.documentDate ? formatDate(ijin.documentDate, timeZone) : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Approved amount</dt>
            <dd className="mt-1 font-medium">
              <Money value={ijin.approvedAmount} />
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Approver</dt>
            <dd className="mt-1 font-medium">{ijin.approver ?? '—'}</dd>
          </div>
          {ijin.documentUrl ? (
            <div className="sm:col-span-2 lg:col-span-4">
              <dt className="text-slate-500">Document link</dt>
              <dd className="mt-1 truncate font-medium">
                <a className="underline decoration-slate-300 underline-offset-2" href={ijin.documentUrl}>
                  {ijin.documentUrl}
                </a>
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <CustomFieldsPanel fields={customFields} values={customValues} timeZone={timeZone} />

      {ijin && correctable ? (
        // A recorded ijin prinsip is correctable after the close; the same form
        // the open year uses, behind the explicit affordance (ADR-0007 §7).
        <CorrectionDisclosure>
          <IjinPrinsipForm
            projectId={detail.project.id}
            ijin={ijin}
            customFields={customFields}
            customValues={customValues}
          />
        </CorrectionDisclosure>
      ) : editable ? (
        <details open={!ijin}>
          <summary className={summaryClass}>{ijin ? 'Update ijin prinsip' : 'Record ijin prinsip'}</summary>
          <IjinPrinsipForm
            projectId={detail.project.id}
            ijin={ijin}
            customFields={customFields}
            customValues={customValues}
          />
        </details>
      ) : !ijin && correctable ? (
        // A record that never existed is not a typo: the closed year offers no
        // way to create one (ADR-0007 §1), so a truthful notice replaces the form.
        <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
          This fiscal year is closed. An ijin prinsip record cannot be added after the close, and
          this project has none.
        </p>
      ) : null}
    </Card>
  );
}

/**
 * The ijin prinsip form (W5b). Shared by the open-year disclosure and the
 * closed-year correction, so both always edit the same fields (ADR-0007 §7).
 * The reason field is present only for an existing record, exactly as before.
 */
function IjinPrinsipForm({
  projectId,
  ijin,
  customFields,
  customValues,
}: {
  projectId: string;
  ijin: ProjectDetail['ijin'];
  customFields: readonly CustomFieldDefinition[];
  customValues: CustomFieldValues;
}) {
  return (
    <Form action={saveIjinPrinsipAction} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <HiddenField name="projectId" value={projectId} />
      <TextField
        label="Document number"
        name="documentNumber"
        defaultValue={ijin?.documentNumber}
        maxLength={120}
      />
      <TextField label="Document date" name="documentDate" type="date" defaultValue={ijin?.documentDate} />
      <MoneyField label="Approved amount" name="approvedAmount" defaultValue={ijin?.approvedAmount ?? 0} required />
      <TextField label="Approver" name="approver" defaultValue={ijin?.approver} maxLength={160} />
      <TextField
        label="Document link"
        name="documentUrl"
        type="url"
        defaultValue={ijin?.documentUrl}
        placeholder="https://…"
        className="sm:col-span-2"
      />
      <div className="sm:col-span-2 lg:col-span-3">
        <TextAreaField label="Notes" name="notes" defaultValue={ijin?.notes} rows={2} />
      </div>
      <CustomFieldInputs fields={customFields} values={customValues} />
      {ijin ? (
        <div className="sm:col-span-2 lg:col-span-3">
          <ReasonField />
        </div>
      ) : null}
      <div className="sm:col-span-2 lg:col-span-3">
        <SubmitButton>{ijin ? 'Update ijin prinsip' : 'Record ijin prinsip'}</SubmitButton>
      </div>
    </Form>
  );
}

const FLAG_LABELS: Record<string, string> = {
  over_approved_budget: 'over approved budget',
  above_submitted_price: 'above submitted price',
  commitments_over_contract: 'commitments over contract',
  project_allocations_over_full_life: 'allocations over full-life allocated',
};

function flagLabel(code: string): string {
  return FLAG_LABELS[code] ?? code;
}

function flagTone(code: string): 'danger' | 'warning' {
  return code === 'above_submitted_price' || code === 'project_allocations_over_full_life'
    ? 'warning'
    : 'danger';
}
