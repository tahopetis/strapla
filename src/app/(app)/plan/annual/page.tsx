import type { Metadata } from 'next';
import Link from 'next/link';
import { Form, HiddenField, SelectField, SubmitButton, TextAreaField } from '@/components/form';
import { Modal, ModalCloseButton } from '@/components/modal';
import { PlanNav } from '@/components/plan-nav';
import {
  Badge,
  Card,
  EmptyState,
  Flash,
  PageHeader,
  StatusBadge,
  Td,
  Th,
  primaryButtonClass,
} from '@/components/ui';
import { DataTable } from '@/components/data-table';
import { planYears } from '@/domain/plan';
import { createAnnualPlanAction } from '@/server/plan/annual-actions';
import { listAnnualPlans } from '@/server/plan/annual-queries';
import { listProgramThreads } from '@/server/plan/program-queries';
import { getCurrentStrategicPlan } from '@/server/plan/queries';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Annual plans' };

const linkClass = 'text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-slate-900';

export default async function AnnualPlansPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;
  const strategicPlan = await getCurrentStrategicPlan();

  if (!strategicPlan) {
    return (
      <div>
        <PageHeader title="Annual plans" description="One annual plan per fiscal year, inside the strategic plan horizon." />
        <PlanNav />
        <EmptyState>
          No strategic plan yet. Create the strategic plan first — annual plans live inside its horizon.
        </EmptyState>
        <p className="mt-4">
          <Link href="/plan/strategic" className={linkClass}>
            Go to the strategic plan
          </Link>
        </p>
      </div>
    );
  }

  const rows = await listAnnualPlans(strategicPlan.id);
  const threads = await listProgramThreads(strategicPlan.id);
  const usedYears = new Set(rows.map((row) => row.annualPlan.fiscalYear));
  const availableYears = planYears(strategicPlan).filter((year) => !usedYears.has(year));
  const canCreate = strategicPlan.status === 'active' && availableYears.length > 0;

  return (
    <div>
      <PageHeader
        title="Annual plans"
        description={`Fiscal years ${strategicPlan.startFiscalYear}–${strategicPlan.endFiscalYear} of ${strategicPlan.name}. One annual plan per fiscal year.`}
        actions={<StatusBadge status={strategicPlan.status} />}
      />
      <PlanNav />
      <Flash error={error} message={message} />

      {strategicPlan.status === 'archived' ? (
        <Card title="The strategic plan is archived" className="mb-6">
          <p className="text-sm text-slate-700">
            This plan is archived and read-only. Its annual plans stay readable below.{' '}
            <Link href="/plan/strategic" className={linkClass}>
              Open the strategic plan
            </Link>{' '}
            to create a successor plan.
          </p>
        </Card>
      ) : strategicPlan.status !== 'active' ? (
        <Card title="The strategic plan is not active yet">
          <p className="text-sm text-slate-700">
            Annual plans can only be created once the strategic plan is active.{' '}
            <Link href="/plan/strategic" className={linkClass}>
              Open the strategic plan
            </Link>{' '}
            to activate it.
          </p>
        </Card>
      ) : canCreate ? (
        <Card
          title="Create an annual plan"
          description="The plan starts as a draft; activate it when the fiscal year's budget is settled."
          className="mb-6"
        >
          <div className="flex justify-end">
            <Modal
              triggerLabel="New annual plan"
              triggerClassName={primaryButtonClass}
              title="New annual plan"
            >
              <Form action={createAnnualPlanAction} className="grid gap-4 sm:grid-cols-2">
                <HiddenField name="planId" value={strategicPlan.id} />
                <SelectField
                  label="Fiscal year"
                  name="fiscalYear"
                  required
                  placeholder="Select a fiscal year"
                  options={availableYears.map((year) => ({ value: String(year), label: `FY${year}` }))}
                />
                <TextAreaField label="Notes" name="notes" rows={2} />
                <div className="flex justify-end gap-2 sm:col-span-2">
                  <ModalCloseButton />
                  <SubmitButton>Create annual plan</SubmitButton>
                </div>
              </Form>
            </Modal>
          </div>
        </Card>
      ) : (
        <Card title="Every fiscal year in the horizon already has an annual plan">
          <p className="text-sm text-slate-700">
            Annual plans exist for all {availableYears.length === 0 ? 'years' : ''} in the horizon. Close a year
            from the annual plan page, or extend the plan horizon.
          </p>
        </Card>
      )}

      <Card title="Annual plans" description="Open a plan to manage its programs and recurring operations.">
        {rows.length === 0 ? (
          <EmptyState>No annual plans yet.</EmptyState>
        ) : (
          <DataTable tableKey="annual-plans">
            <thead>
              <tr>
                <Th>Fiscal year</Th>
                <Th>Status</Th>
                <Th>Programs</Th>
                <Th>Recurring ops</Th>
                <Th>Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.annualPlan.id}>
                  <Td className="font-medium">FY{row.annualPlan.fiscalYear}</Td>
                  <Td>
                    <StatusBadge status={row.annualPlan.status} />
                  </Td>
                  <Td>
                    <Badge>{row.programCount}</Badge>
                  </Td>
                  <Td>
                    <Badge>{row.recurringOpsCount}</Badge>
                  </Td>
                  <Td>
                    <Link href={`/plan/annual/${row.annualPlan.id}`} className={linkClass}>
                      Open
                    </Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        )}
      </Card>

      <Card
        title="Program threads"
        description="Programs that continue across fiscal years; carry-over lands on the continuation program."
      >
        {threads.length === 0 ? (
          <EmptyState>No programs yet. Add programs inside an annual plan.</EmptyState>
        ) : (
          <ul className="space-y-3 text-sm">
            {threads.map((thread) => (
              <li key={thread.rootId} className="flex flex-wrap items-center gap-2">
                {thread.entries.map((entry, index) => (
                  <span key={entry.programId} className="flex items-center gap-2">
                    {index > 0 ? <span className="text-slate-400">→</span> : null}
                    <Link href={`/plan/programs/${entry.programId}`} className={linkClass}>
                      FY{entry.fiscalYear} {entry.code}
                    </Link>
                    <span className="text-xs text-slate-500">{entry.name}</span>
                    {index === thread.entries.length - 1 ? null : null}
                  </span>
                ))}
                {thread.entries.length === 1 ? (
                  <span className="text-xs text-slate-500">(no continuation yet)</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
