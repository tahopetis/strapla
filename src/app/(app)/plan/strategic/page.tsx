import type { Metadata } from 'next';
import { Fragment } from 'react';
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
import { Modal, ModalCloseButton } from '@/components/modal';
import { PlanImportWizard } from '@/components/plan/plan-import-wizard';
import { PlanActivationFooter, type PlanActivation } from '@/components/plan/plan-activation-footer';
import { PlanHeaderActions } from '@/components/plan/plan-header-actions';
import { PlanNav } from '@/components/plan-nav';
import {
  Badge,
  Card,
  EmptyState,
  Flash,
  Money,
  PageHeader,
  Td,
  Th,
  primaryButtonClass,
} from '@/components/ui';
import { DataTable } from '@/components/data-table';
import type { StrategicPlan } from '@/db/schema';
import { getInstanceSettings } from '@/server/settings/instance';
import { latestPlanEndYear } from '@/domain/plan';
import type { CustomFieldDefinition, CustomFieldValues } from '@/domain/custom-fields';
import type { InitiativeEnvelopeRow } from '@/server/plan/queries';
import {
  getCurrentStrategicPlan,
  listArchivedPlans,
  listInitiativeEnvelopeRows,
} from '@/server/plan/queries';
import { listCustomFieldDefinitions, readCustomFieldValuesMap } from '@/server/custom-fields/data';
import { listOwnerSuggestions } from '@/server/plan/owner-queries';
import {
  activatePlanAction,
  archivePlanAction,
  createInitiativeAction,
  createPlanAction,
  updateInitiativeAction,
  updatePlanAction,
  voidInitiativeAction,
} from '@/server/plan/actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Strategic plan' };

/** One header per column in the initiatives register below. */
const INITIATIVE_COLUMNS = 11;


export default async function StrategicPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;
  const currentYear = new Date().getFullYear();
  const plan = await getCurrentStrategicPlan();
  const rows = plan ? await listInitiativeEnvelopeRows(plan.id) : [];
  const editable = plan !== null && plan.status !== 'archived';
  // Between the archive and the successor, the archived plan stays visible with
  // the create card for its successor (#109). The default horizon starts after
  // the most recent archived plan.
  const archivedPlans = plan?.status === 'archived' ? await listArchivedPlans() : [];
  const archivedEnd = latestPlanEndYear(archivedPlans.map((row) => row.plan));
  const successorStartYear =
    plan?.status === 'archived' ? (archivedEnd ?? plan.endFiscalYear) + 1 : null;
  const settings = await getInstanceSettings();
  const [initiativeFields, initiativeValues, ownerSuggestions] = await Promise.all([
    listCustomFieldDefinitions('strategic_initiative'),
    readCustomFieldValuesMap(
      'strategic_initiative',
      rows.map((row) => row.initiative.id),
    ),
    plan ? listOwnerSuggestions(plan.id) : Promise.resolve([]),
  ]);

  return (
    <div>
      <PageHeader
        title="Strategic plan & initiatives"
        description="The five-year horizon and the initiatives that carry the budget envelopes."
        actions={
          plan ? (
            <PlanHeaderActions status={plan.status}>
              <PlanImportWizard
                scope="strategic-plan"
                strategicPlanId={plan.id}
                fiscalYear={plan.startFiscalYear}
                dataSets={['strategic-initiatives']}
                parentOptions={{ strategicInitiatives: [], annualPrograms: [] }}
                guardError={
                  plan.status === 'draft'
                    ? null
                    : plan.status === 'archived'
                      ? 'The strategic plan is archived and read-only.'
                      : 'Strategic initiatives can only be imported into a draft strategic plan.'
                }
                triggerLabel="Import initiatives"
              />
            </PlanHeaderActions>
          ) : undefined
        }
      />
      <PlanNav />
      <Flash error={error} message={message} />

      {plan === null ? (
        <CreatePlanCard
          title="Create the strategic plan"
          description={`The five-year horizon, for example ${currentYear} to ${currentYear + 4}. One plan is active at a time; a successor starts after the archived plan.`}
          startFiscalYear={currentYear}
        />
      ) : (
        <div className="space-y-6">
          {plan.status === 'archived' ? (
            <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
              This plan is archived and read-only. Create a successor plan to continue the portfolio.
            </p>
          ) : null}
          <PlanDetailsCard plan={plan} editable={editable} />
          {successorStartYear === null ? null : (
            <CreatePlanCard
              title="Create the successor plan"
              description="The successor starts after the archived horizon and begins as a draft. One plan is active at a time."
              startFiscalYear={successorStartYear}
            />
          )}
          <InitiativesSection
            plan={plan}
            rows={rows}
            editable={editable}
            customFields={initiativeFields}
            customValues={initiativeValues}
            ownerSuggestions={ownerSuggestions}
            timeZone={settings.timeZone}
            activation={
              plan.status === 'draft'
                ? { action: activatePlanAction, id: plan.id, label: 'Activate plan' }
                : undefined
            }
          />
        </div>
      )}
    </div>
  );
}

function CreatePlanCard({
  title,
  description,
  startFiscalYear,
}: {
  title: string;
  description: string;
  startFiscalYear: number;
}) {
  const horizonEnd = startFiscalYear + 4;
  return (
    <Card title={title} description={description}>
      <div className="flex justify-end">
        <Modal
          triggerLabel="New strategic plan"
          triggerClassName={primaryButtonClass}
          title="New strategic plan"
          description="The plan starts as a draft: one plan is active at a time, and a successor starts after the archived horizon."
        >
          <Form action={createPlanAction} className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Plan name"
              name="name"
              required
              placeholder={`IT Strategic Plan ${startFiscalYear}–${horizonEnd}`}
              maxLength={160}
              className="sm:col-span-2"
            />
            <TextField
              label="Start fiscal year"
              name="startFiscalYear"
              required
              defaultValue={String(startFiscalYear)}
              maxLength={4}
            />
            <TextField
              label="End fiscal year"
              name="endFiscalYear"
              required
              defaultValue={String(horizonEnd)}
              maxLength={4}
            />
            <div className="flex justify-end gap-2 sm:col-span-2">
              <ModalCloseButton />
              <SubmitButton>Create plan</SubmitButton>
            </div>
          </Form>
        </Modal>
      </div>
    </Card>
  );
}

function PlanDetailsCard({ plan, editable }: { plan: StrategicPlan; editable: boolean }) {
  return (
    <Card title="Plan details">
      <dl className="grid gap-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-slate-500">Name</dt>
          <dd className="mt-1 font-medium">{plan.name}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Horizon</dt>
          <dd className="mt-1 font-medium">
            {plan.startFiscalYear}–{plan.endFiscalYear}
          </dd>
        </div>
      </dl>

      {editable ? (
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
          <Modal triggerLabel="Edit plan" title="Edit plan">
            <Form action={updatePlanAction} className="grid gap-4 sm:grid-cols-2">
              <HiddenField name="id" value={plan.id} />
              <TextField
                label="Plan name"
                name="name"
                defaultValue={plan.name}
                required
                maxLength={160}
                className="sm:col-span-2"
              />
              <TextField
                label="Start fiscal year"
                name="startFiscalYear"
                defaultValue={String(plan.startFiscalYear)}
                required
                maxLength={4}
              />
              <TextField
                label="End fiscal year"
                name="endFiscalYear"
                defaultValue={String(plan.endFiscalYear)}
                required
                maxLength={4}
              />
              <div className="sm:col-span-2">
                <ReasonField />
              </div>
              <div className="flex justify-end gap-2 sm:col-span-2">
                <ModalCloseButton />
                <SubmitButton>Save changes</SubmitButton>
              </div>
            </Form>
          </Modal>

          <ConfirmDialog
            action={archivePlanAction}
            triggerLabel="Archive plan"
            title="Archive the strategic plan?"
            consequence="Archiving is final: the plan and everything under it become read-only."
            confirmLabel="Archive plan"
          >
            <HiddenField name="id" value={plan.id} />
            <ReasonField hint="Recorded in the audit trail." />
          </ConfirmDialog>
        </div>
      ) : null}
    </Card>
  );
}

function InitiativesSection({
  plan,
  rows,
  editable,
  customFields,
  customValues,
  ownerSuggestions,
  activation,
  timeZone,
}: {
  plan: StrategicPlan;
  rows: InitiativeEnvelopeRow[];
  editable: boolean;
  customFields: readonly CustomFieldDefinition[];
  customValues: Map<string, CustomFieldValues>;
  ownerSuggestions: readonly string[];
  activation?: PlanActivation;
  timeZone: string;
}) {
  const missingSplit = rows.some(
    (row) =>
      row.initiative.envelopeCapex + row.initiative.envelopeOpex === 0 && row.programCount > 0,
  );

  return (
    <Card
      title="Strategic initiatives"
      description="An initiative has a capex and an opex five-year envelope that never share headroom; the initiative code is per plan."
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{rows.length}</Badge>
          {editable ? (
            <Modal
              triggerLabel="Add initiative"
              triggerClassName={primaryButtonClass}
              title="Add initiative"
              className="max-w-3xl"
            >
              <Form
                action={createInitiativeAction}
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              >
                <HiddenField name="planId" value={plan.id} />
                <TextField label="Code" name="code" required placeholder="SI-01" maxLength={20} />
                <TextField label="Name" name="name" required maxLength={160} />
                <OwnerField suggestions={ownerSuggestions} />
                <MoneyField label="Capex envelope" name="envelopeCapex" required />
                <MoneyField label="Opex envelope" name="envelopeOpex" required />
                <MoneyField
                  label="Prior program budget consumed (capex)"
                  name="priorCapex"
                  required
                  hint="Opening balance consumed before the first fiscal year tracked here."
                />
                <MoneyField label="Prior program budget consumed (opex)" name="priorOpex" required />
                <TextField label="Notes" name="notes" />
                <div className="sm:col-span-2 lg:col-span-3">
                  <TextAreaField label="Objective" name="objective" rows={2} />
                </div>
                <CustomFieldInputs fields={customFields} />
                <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
                  <ModalCloseButton />
                  <SubmitButton>Add initiative</SubmitButton>
                </div>
              </Form>
            </Modal>
          ) : null}
        </div>
      }
      footer={activation ? <PlanActivationFooter {...activation} /> : undefined}
    >
      {rows.length === 0 ? (
        <EmptyState>
          {editable
            ? 'No initiatives yet. Add the first initiative with its envelope.'
            : 'No strategic initiatives in this plan.'}
        </EmptyState>
      ) : (
        <>
          <DataTable tableKey="strategic-initiatives">
            <thead>
              <tr>
                <Th>Initiative</Th>
                <Th>Capex envelope</Th>
                <Th>Capex prior</Th>
                <Th>Capex programs</Th>
                <Th>Capex headroom</Th>
                <Th>Opex envelope</Th>
                <Th>Opex prior</Th>
                <Th>Opex programs</Th>
                <Th>Opex headroom</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <InitiativeRow
                  key={row.initiative.id}
                  row={row}
                  editable={editable}
                  customFields={customFields}
                  customValues={customValues.get(row.initiative.id)}
                  ownerSuggestions={ownerSuggestions}
                  timeZone={timeZone}
                />
              ))}
            </tbody>
          </DataTable>
          {missingSplit ? (
            <p className="mt-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {editable
                ? 'An initiative with no capex/opex envelope split yet is not carried over automatically: set both component envelopes (and both prior consumed figures) in its edit form.'
                : 'An initiative has no capex/opex envelope split yet; the archived plan keeps the recorded figures as they were.'}
            </p>
          ) : null}
        </>
      )}
    </Card>
  );
}

/** A money body cell; a headroom overrun is marked in red. */
function MoneyCell({ value, over = false }: { value: number; over?: boolean }) {
  return (
    <Td className={`whitespace-nowrap ${over ? 'text-red-700' : ''}`}>
      <Money value={value} />
    </Td>
  );
}

function InitiativeRow({
  row,
  editable,
  customFields,
  customValues,
  ownerSuggestions,
  timeZone,
}: {
  row: InitiativeEnvelopeRow;
  editable: boolean;
  customFields: readonly CustomFieldDefinition[];
  customValues?: CustomFieldValues;
  ownerSuggestions: readonly string[];
  timeZone: string;
}) {
  const { initiative, programCapex, programOpex, check } = row;
  const capex = check.capex;
  const opex = check.opex;
  const hasCustomValues = customFields.some((field) => customValues?.[field.id] !== undefined);

  return (
    <Fragment>
      <tr>
        <Td>
          <p className="font-medium">
            {initiative.code} · {initiative.name}
          </p>
          {initiative.owner ? <p className="text-slate-600">Owner: {initiative.owner}</p> : null}
          {initiative.objective ? (
            <p className="mt-1 text-slate-600">{initiative.objective}</p>
          ) : null}
        </Td>
        <MoneyCell value={initiative.envelopeCapex} />
        <MoneyCell value={initiative.priorProgramBudgetUsedCapex} />
        <MoneyCell value={programCapex} />
        <MoneyCell value={capex.remaining} over={capex.over} />
        <MoneyCell value={initiative.envelopeOpex} />
        <MoneyCell value={initiative.priorProgramBudgetUsedOpex} />
        <MoneyCell value={programOpex} />
        <MoneyCell value={opex.remaining} over={opex.over} />
        <Td>
          <Badge tone={check.over ? 'danger' : 'success'}>
            {check.over ? 'Over envelope' : 'Within envelope'}
          </Badge>
        </Td>
        <Td className="text-right">
          {editable ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Modal triggerLabel="Edit initiative" title="Edit initiative" className="max-w-3xl">
                <Form
                  action={updateInitiativeAction}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  <HiddenField name="id" value={initiative.id} />
                  <TextField
                    label="Code"
                    name="code"
                    defaultValue={initiative.code}
                    required
                    maxLength={20}
                  />
                  <TextField
                    label="Name"
                    name="name"
                    defaultValue={initiative.name}
                    required
                    maxLength={160}
                  />
                  <OwnerField defaultValue={initiative.owner} suggestions={ownerSuggestions} />
                  <MoneyField
                    label="Capex envelope"
                    name="envelopeCapex"
                    defaultValue={initiative.envelopeCapex}
                    required
                  />
                  <MoneyField
                    label="Opex envelope"
                    name="envelopeOpex"
                    defaultValue={initiative.envelopeOpex}
                    required
                  />
                  <MoneyField
                    label="Prior program budget consumed (capex)"
                    name="priorCapex"
                    defaultValue={initiative.priorProgramBudgetUsedCapex}
                    required
                  />
                  <MoneyField
                    label="Prior program budget consumed (opex)"
                    name="priorOpex"
                    defaultValue={initiative.priorProgramBudgetUsedOpex}
                    required
                  />
                  <TextField label="Notes" name="notes" defaultValue={initiative.notes} />
                  <div className="sm:col-span-2">
                    <TextAreaField
                      label="Objective"
                      name="objective"
                      defaultValue={initiative.objective}
                      rows={2}
                    />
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
              </Modal>

              <ConfirmDialog
                action={voidInitiativeAction}
                triggerLabel="Void initiative"
                title="Void this initiative?"
                consequence="Voiding keeps the record and its history but removes it from the active plan."
                confirmLabel="Void initiative"
              >
                <HiddenField name="id" value={initiative.id} />
                <ReasonField hint="Recorded in the audit trail." />
              </ConfirmDialog>
            </div>
          ) : null}
        </Td>
      </tr>
      {hasCustomValues ? (
        <tr>
          <Td colSpan={INITIATIVE_COLUMNS} className="pt-0">
            <CustomFieldsPanel fields={customFields} values={customValues} timeZone={timeZone} />
          </Td>
        </tr>
      ) : null}
    </Fragment>
  );
}
