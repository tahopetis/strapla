import type { Metadata } from 'next';
import Link from 'next/link';
import { CustomFieldInputs } from '@/components/custom-fields';
import {
  Form,
  MoneyField,
  OwnerField,
  SelectField,
  SubmitButton,
  TextField,
} from '@/components/form';
import { Modal, ModalCloseButton } from '@/components/modal';
import { PlanImportWizard } from '@/components/plan/plan-import-wizard';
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
import type { ProjectListRow } from '@/server/plan/project-queries';
import { listAnnualPlans } from '@/server/plan/annual-queries';
import { listCustomFieldDefinitions } from '@/server/custom-fields/data';
import { getDraftAnnualPlanScene } from '@/server/plan/plan-import-queries';
import { listProgramOptions, listProjects } from '@/server/plan/project-queries';
import { createProjectAction } from '@/server/plan/project-actions';
import { getCurrentStrategicPlan } from '@/server/plan/queries';
import { listOwnerSuggestions } from '@/server/plan/owner-queries';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Projects' };

const linkClass = 'text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-900';

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;
  const plan = await getCurrentStrategicPlan();

  if (!plan) {
    return (
      <div>
        <PageHeader title="Projects" description="Multi-year projects with their full-life funding and procurement record." />
        <PlanNav />
        <EmptyState>No strategic plan yet. Create the strategic plan and its annual programs first.</EmptyState>
        <p className="mt-4">
          <Link href="/plan/strategic" className={linkClass}>
            Go to the strategic plan
          </Link>
        </p>
      </div>
    );
  }

  // The popup import wizard (#129) needs a target annual plan; the register has
  // no year of its own, so it targets the draft year the cycle is building.
  const importScene =
    plan.status === 'archived' ? null : await getDraftAnnualPlanScene(plan.id);

  const [rows, programOptions, annualPlans, projectFields, ownerSuggestions] =
    await Promise.all([
      listProjects(plan.id),
      listProgramOptions(plan.id),
      listAnnualPlans(plan.id),
      listCustomFieldDefinitions('project'),
      listOwnerSuggestions(plan.id),
    ]);
  const activeYear =
    annualPlans.find((row) => row.annualPlan.status === 'active')?.annualPlan.fiscalYear ??
    plan.startFiscalYear + 1;
  const canCreate = plan.status === 'active' && programOptions.length > 0;

  return (
    <div>
      <PageHeader
        title="Projects"
        description={`Multi-year projects under the annual programs of ${plan.name}. A project is created once and appears in every active fiscal year.`}
        actions={
          importScene ? (
            <PlanImportWizard
              scope="annual-plan"
              annualPlanId={importScene.annualPlan.id}
              fiscalYear={importScene.fiscalYear}
              dataSets={['projects', 'project-year-allocations']}
              dataSetStatus={importScene.dataSetStatus}
              parentOptions={importScene.parentOptions}
              guardError={importScene.guardError}
              triggerLabel="Import projects"
            />
          ) : undefined
        }
      />
      <PlanNav />
      <Flash error={error} message={message} />

      {plan.status === 'archived' ? (
        <Card title="The strategic plan is archived" className="mb-6">
          <p className="text-sm text-slate-700">
            This plan is archived and read-only. Its projects stay readable below.{' '}
            <Link href="/plan/strategic" className={linkClass}>
              Open the strategic plan
            </Link>{' '}
            to create a successor plan.
          </p>
        </Card>
      ) : plan.status !== 'active' ? (
        <Card title="The strategic plan is not active yet" className="mb-6">
          <p className="text-sm text-slate-700">
            Projects can only be created once the strategic plan is active.{' '}
            <Link href="/plan/strategic" className={linkClass}>
              Open the strategic plan
            </Link>{' '}
            to activate it.
          </p>
        </Card>
      ) : programOptions.length === 0 ? (
        <Card title="No annual programs yet" className="mb-6">
          <p className="text-sm text-slate-700">
            A project is derived from an annual program. Create the first program in an annual plan.{' '}
            <Link href="/plan/annual" className={linkClass}>
              Open annual plans
            </Link>
          </p>
        </Card>
      ) : canCreate ? (
        <div className="mb-6">
          <Modal
            triggerLabel="New project"
            triggerClassName={primaryButtonClass}
            title="Create project"
            description="The full-life figures are recorded now; annual allocations are added on the project page."
            className="max-w-3xl"
          >
            <Form action={createProjectAction} className="grid gap-4 sm:grid-cols-2">
              <SelectField
                label="Originating program"
                name="originatingProgramId"
                required
                placeholder="Select an annual program"
                options={programOptions}
              />
              <TextField label="Name" name="name" required maxLength={160} />
              <TextField
                label="Project code"
                name="code"
                placeholder="Auto: PRJ-<FY>-<nnn>"
                hint="Leave empty to generate the next code for the start fiscal year."
                maxLength={40}
              />
              <OwnerField suggestions={ownerSuggestions} />
              <TextField label="External reference" name="externalReference" maxLength={120} />
              <TextField
                label="Start fiscal year"
                name="startFiscalYear"
                required
                defaultValue={String(activeYear)}
                maxLength={4}
              />
              <TextField
                label="End fiscal year"
                name="endFiscalYear"
                required
                defaultValue={String(activeYear)}
                maxLength={4}
              />
              <MoneyField label="Full-life allocated budget" name="allocatedBudgetFullLife" defaultValue={0} required />
              <MoneyField label="Submitted price" name="submittedPrice" hint="Highest vendor quote." />
              <MoneyField label="Final deal price" name="finalDealPrice" hint="Contract value when known." />
              <CustomFieldInputs fields={projectFields} />
              <div className="flex justify-end gap-2 sm:col-span-2">
                <ModalCloseButton />
                <SubmitButton>Create project</SubmitButton>
              </div>
            </Form>
          </Modal>
        </div>
      ) : null}

      <Card title="Project register" description="Open a project to record its ijin prinsip and full-life figures.">
        {rows.length === 0 ? (
          <EmptyState>No projects yet.</EmptyState>
        ) : (
          <DataTable
            tableKey="projects"
            filterConfig={{
              exclude: ['Program / SI', 'Flags'],
              extra: [
                { key: 'program', label: 'Program', attribute: 'data-filter-program' },
                { key: 'si', label: 'Strategic initiative', attribute: 'data-filter-si' },
                { key: 'flags', label: 'Flags', attribute: 'data-filter-flags' },
              ],
            }}
          >
            <thead>
              <tr>
                <Th>Project</Th>
                <Th>Program / SI</Th>
                <Th>Years</Th>
                <Th>Allocated</Th>
                <Th>Approved</Th>
                <Th>Final deal</Th>
                <Th>Flags</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <ProjectRow key={row.project.id} row={row} />
              ))}
            </tbody>
          </DataTable>
        )}
      </Card>
    </div>
  );
}

function ProjectRow({ row }: { row: ProjectListRow }) {
  const { project, flags } = row;
  const flagLabels = [
    project.status === 'cancelled' ? 'cancelled' : null,
    flags.overApprovedBudget ? 'over approved' : null,
    flags.overSubmittedPrice ? 'above submitted' : null,
    project.status === 'active' && !flags.overApprovedBudget && !flags.overSubmittedPrice ? 'ok' : null,
  ].filter((label): label is string => label !== null);
  return (
    <tr
      data-filter-program={row.programCode}
      data-filter-si={`${row.siCode} · ${row.siName}`}
      data-filter-flags={flagLabels.join(' · ')}
    >
      <Td>
        <p className="font-medium">{project.code}</p>
        <p className="text-slate-600">{project.name}</p>
      </Td>
      <Td>
        <p>{row.programCode}</p>
        <p className="text-slate-600">
          {row.siCode} · {row.siName}
        </p>
      </Td>
      <Td className="whitespace-nowrap">
        {project.startFiscalYear}–{project.endFiscalYear}
      </Td>
      <Td className="whitespace-nowrap">
        <Money value={project.allocatedBudgetFullLife} />
      </Td>
      <Td className="whitespace-nowrap">
        <Money value={row.ijin?.approvedAmount ?? null} />
      </Td>
      <Td className="whitespace-nowrap">
        <Money value={project.finalDealPrice} />
      </Td>
      <Td>
        <div className="flex flex-wrap gap-1">
          {project.status === 'cancelled' ? <Badge tone="danger">cancelled</Badge> : null}
          {flags.overApprovedBudget ? <Badge tone="danger">over approved</Badge> : null}
          {flags.overSubmittedPrice ? <Badge tone="warning">above submitted</Badge> : null}
          {project.status === 'active' && !flags.overApprovedBudget && !flags.overSubmittedPrice ? (
            <Badge tone="success">ok</Badge>
          ) : null}
        </div>
      </Td>
      <Td className="text-right">
        <Link href={`/plan/projects/${project.id}`} className={linkClass}>
          Open
        </Link>
      </Td>
    </tr>
  );
}
