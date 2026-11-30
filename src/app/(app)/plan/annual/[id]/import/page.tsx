import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PlanImportWizard } from '@/components/plan/plan-import-wizard';
import { PlanNav } from '@/components/plan-nav';
import { Card, Flash, PageHeader, StatusBadge } from '@/components/ui';
import {
  PLAN_IMPORT_DATA_SETS,
  type PlanImportDataSetId,
} from '@/lib/plan-import/field-list';
import { isRecordId } from '@/lib/record-id';
import { getPlanImportScene } from '@/server/plan/plan-import-queries';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Import plan data' };

const DATA_SET_ORDER: readonly PlanImportDataSetId[] = [
  'annual-programs',
  'projects',
  'project-year-allocations',
];

/**
 * The recurring plan-data import (issue #110): annual programs, projects and
 * project year allocations from the generated CSV/XLSX templates into a draft
 * annual plan, one data set at a time. The server action owns every guard,
 * validation and the transactional load; this page only explains the cycle and
 * renders the wizard (or the guard that blocks it).
 */
export default async function PlanImportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { id } = await params;
  if (!isRecordId(id)) notFound();
  const { error, message } = await searchParams;
  const scene = await getPlanImportScene(id);
  if (!scene) notFound();

  const annualPlan = scene.annualPlan;
  const fiscalYear = scene.fiscalYear;

  return (
    <div>
      <PageHeader
        title="Import plan data"
        description={`Build FY${fiscalYear} of ${scene.strategicPlan.name} from the generated templates, one data set at a time.`}
        actions={
          <>
            <StatusBadge status={annualPlan.status} />
            <Link
              href={`/plan/annual/${annualPlan.id}`}
              className="text-sm text-slate-600 hover:text-slate-900"
            >
              ← Annual plan
            </Link>
          </>
        }
      />
      <PlanNav />
      <Flash error={error} message={message} />

      <div className="space-y-6">
        {scene.guardError ? (
          <Card title="The import is not available" description="The year cannot receive this load.">
            <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              {scene.guardError}
            </p>
            <p className="mt-4 text-sm text-slate-700">
              The plan-data import fills an <strong>empty draft</strong> fiscal year before the previous
              year is closed. Import the annual programs, the projects and their allocations, then close
              the previous fiscal year, then activate this one when its budget is settled.
            </p>
          </Card>
        ) : (
          <>
          <Card
            title="Import wizard"
            description="Template, upload/validate, load. The template and parser include the active custom fields for the chosen data set; validation writes nothing and the load is one transaction."
          >
            <PlanImportWizard
              annualPlanId={annualPlan.id}
              fiscalYear={fiscalYear}
              dataSetStatus={scene.dataSetStatus}
            />
          </Card>

          <Card
            title="Data sets"
            description="Each data set loads once into this draft year. The import keeps the sets that are still empty."
          >
            <ul className="divide-y divide-slate-100 text-sm">
              {DATA_SET_ORDER.map((id) => {
                const status = scene.dataSetStatus[id];
                return (
                  <li key={id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">{PLAN_IMPORT_DATA_SETS[id].title}</p>
                      {status.available ? null : (
                        <p className="mt-1 text-sm text-amber-800">{status.message}</p>
                      )}
                    </div>
                    <span
                      className={
                        status.available
                          ? 'rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800'
                          : 'rounded bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800'
                      }
                    >
                      {status.available ? 'available' : 'already loaded'}
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
          </>
        )}

        <Card title="Load order and the year cycle" description="Each data set depends on the one before it.">
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>
              <strong>Annual programs</strong> — the year&apos;s programs with their budgets. Each row&apos;s
              SI code must exist in the strategic plan; an optional continuation program code must name a
              program of the same initiative in an earlier year.
            </li>
            <li>
              <strong>Projects</strong> — new projects with their full-life figures and ijin prinsip
              records. Each row&apos;s originating program must already exist in this fiscal year, and the
              project years must stay inside the plan horizon.
            </li>
            <li>
              <strong>Project year allocations</strong> — one allocation per project for this fiscal year,
              tied to a program of this year in the same initiative as the project&apos;s originating
              program. A project that already has an allocation for the year is refused.
            </li>
          </ol>
          <p className="mt-4 text-xs text-slate-500">
            Then close the previous fiscal year: its carry-over targets are the continuation programs you
            imported. Activate this year afterwards. The import only creates records — it never updates
            an existing one — and a file with any invalid row writes nothing.
          </p>
        </Card>
      </div>
    </div>
  );
}
