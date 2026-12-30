import type { Metadata } from 'next';
import { DataTable } from '@/components/data-table';
import { ReportNote, ReportShell } from '@/components/report-shell';
import { Card, Money, Td, Th } from '@/components/ui';
import {
  type DivisionBudgetOwnedRow,
  type DivisionProgramComponent,
  type DivisionProjectComponent,
  type DivisionProjectsRunRow,
  type DivisionRecurringOpsAmounts,
} from '@/domain/division-report';
import { getDivisionReport } from '@/server/plan/division-report-queries';
import { getCurrentStrategicPlan } from '@/server/plan/queries';
import { CorrectionBadge, CorrectionNote } from '../correction-marker';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Division budget and spend' };

const PROGRAM_COLUMN_LABELS = [
  'effective budget',
  'carry-in',
  'available',
  'allocated to projects',
  'unallocated',
  'committed',
  'spent',
  'program remaining',
] as const;

const BUDGET_COLUMN_COUNT = 2 + PROGRAM_COLUMN_LABELS.length * 2 + 5;
const PROJECT_COLUMN_COUNT = 2 + 3 * 2;

function programHeaders(component: 'Capex' | 'Opex') {
  return PROGRAM_COLUMN_LABELS.map((label) => (
    <Th key={`${component}-${label}`}>{`${component} ${label}`}</Th>
  ));
}

function MoneyTd({ value }: { value: number }) {
  return (
    <Td className="whitespace-nowrap">
      <Money value={value} />
    </Td>
  );
}

function ProgramCells({ values }: { values: DivisionProgramComponent }) {
  return (
    <>
      <MoneyTd value={values.effectiveBudget} />
      <MoneyTd value={values.carryIn} />
      <MoneyTd value={values.available} />
      <MoneyTd value={values.allocated} />
      <MoneyTd value={values.unallocated} />
      <MoneyTd value={values.committed} />
      <MoneyTd value={values.spent} />
      <MoneyTd value={values.remaining} />
    </>
  );
}

function RecurringCells({ values }: { values: DivisionRecurringOpsAmounts }) {
  return (
    <>
      <MoneyTd value={values.budget} />
      <MoneyTd value={values.carryIn} />
      <MoneyTd value={values.committed} />
      <MoneyTd value={values.spent} />
      <MoneyTd value={values.remaining} />
    </>
  );
}

function ProjectCells({ values }: { values: DivisionProjectComponent }) {
  return (
    <>
      <MoneyTd value={values.allocated} />
      <MoneyTd value={values.committed} />
      <MoneyTd value={values.spent} />
    </>
  );
}

function OwnerCell({ row }: { row: DivisionBudgetOwnedRow | DivisionProjectsRunRow }) {
  return (
    <Td>
      <p className="font-medium">{row.owner}</p>
      {row.corrected ? (
        <div className="mt-1">
          <CorrectionBadge />
        </div>
      ) : null}
    </Td>
  );
}

export default async function DivisionReportPage() {
  const plan = await getCurrentStrategicPlan();
  if (!plan) {
    return <p className="text-sm text-slate-600">Create the strategic plan to see this report.</p>;
  }
  const report = await getDivisionReport(plan.id);
  const hasCorrections =
    report.budgetOwned.some((row) => row.corrected) ||
    report.projectsRun.some((row) => row.corrected);

  return (
    <ReportShell
      title="Division budget and spend"
      description={`${plan.name} · fiscal years ${plan.startFiscalYear}–${plan.endFiscalYear} · by owner`}
      reportKey="division"
    >
      <ReportNote>
        Owners are trimmed and grouped case-insensitively across annual programs, projects and recurring
        ops; a blank owner is Unassigned. Effective budgets and allocations include posted revisions.
        Program remaining = available − open commitments − current-year spend, per component;
        cross-year settlements and prior-year openings do not reduce it, and recurring ops remaining
        uses the same rule. All project consumption counts under the program owner, never the project
        owner. Capex and opex are shown separately and never netted.
      </ReportNote>

      <Card
        title="Budget owned"
        description="Annual programs and recurring ops by owner and fiscal year. A blank owner is Unassigned."
      >
        <DataTable tableKey="division-budget-owned">
          <thead>
            <tr>
              <Th>Owner</Th>
              <Th>FY</Th>
              {programHeaders('Capex')}
              {programHeaders('Opex')}
              <Th>Recurring opex budget</Th>
              <Th>Recurring opex carry-in</Th>
              <Th>Recurring opex committed</Th>
              <Th>Recurring opex spent</Th>
              <Th>Recurring opex remaining</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.budgetOwned.length === 0 ? (
              <tr>
                <Td colSpan={BUDGET_COLUMN_COUNT} className="text-slate-600">
                  No budget owned records for this plan.
                </Td>
              </tr>
            ) : (
              report.budgetOwned.map((row) => (
                <tr key={`${row.ownerKey}:${row.fiscalYear}`}>
                  <OwnerCell row={row} />
                  <Td className="whitespace-nowrap">{row.fiscalYear}</Td>
                  <ProgramCells values={row.programs.capex} />
                  <ProgramCells values={row.programs.opex} />
                  <RecurringCells values={row.recurringOps} />
                </tr>
              ))
            )}
          </tbody>
          <tfoot className="border-t-2 border-slate-300 font-medium">
            <tr>
              <Td colSpan={2}>Whole report total — all rows</Td>
              <ProgramCells values={report.totals.budgetOwned.programs.capex} />
              <ProgramCells values={report.totals.budgetOwned.programs.opex} />
              <RecurringCells values={report.totals.budgetOwned.recurringOps} />
            </tr>
          </tfoot>
        </DataTable>
        <p className="mt-3 text-xs text-slate-500">
          Totals cover the whole report, not only the filtered rows.
        </p>
      </Card>

      <Card
        title="Projects run"
        description="Project year allocations, commitments and spend by project owner and allocation fiscal year. No remaining column: the budget belongs to the program owner."
      >
        <DataTable tableKey="division-projects-run">
          <thead>
            <tr>
              <Th>Owner</Th>
              <Th>FY</Th>
              <Th>Capex allocated</Th>
              <Th>Capex committed</Th>
              <Th>Capex spent</Th>
              <Th>Opex allocated</Th>
              <Th>Opex committed</Th>
              <Th>Opex spent</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {report.projectsRun.length === 0 ? (
              <tr>
                <Td colSpan={PROJECT_COLUMN_COUNT} className="text-slate-600">
                  No project year allocations for this plan.
                </Td>
              </tr>
            ) : (
              report.projectsRun.map((row) => (
                <tr key={`${row.ownerKey}:${row.fiscalYear}`}>
                  <OwnerCell row={row} />
                  <Td className="whitespace-nowrap">{row.fiscalYear}</Td>
                  <ProjectCells values={row.capex} />
                  <ProjectCells values={row.opex} />
                </tr>
              ))
            )}
          </tbody>
          <tfoot className="border-t-2 border-slate-300 font-medium">
            <tr>
              <Td colSpan={2}>Whole report total — all rows</Td>
              <ProjectCells values={report.totals.projectsRun.capex} />
              <ProjectCells values={report.totals.projectsRun.opex} />
            </tr>
          </tfoot>
        </DataTable>
        <p className="mt-3 text-xs text-slate-500">
          Totals cover the whole report, not only the filtered rows.
        </p>
      </Card>

      {hasCorrections ? <CorrectionNote /> : null}
    </ReportShell>
  );
}
