import { planImportScopeFor, isPlanImportDataSetId } from '@/lib/plan-import/field-list';
import {
  buildPlanCsvTemplate,
  buildPlanXlsxTemplate,
  planTemplateFileName,
} from '@/lib/plan-import/template';
import { requireUser } from '@/server/auth/session';
import { listPlanImportRegistryFields } from '@/server/plan/plan-import-fields';
import { getCurrentStrategicPlan } from '@/server/plan/queries';

export const dynamic = 'force-dynamic';

/**
 * Template download for the strategic-initiatives data set (#129).
 *
 * The same declared field list and live custom-field registry feed the writer as
 * for the annual-plan templates, scoped to the current strategic plan: example
 * dates and the reason convention follow the plan's start year. The popup
 * wizard links here from the strategic plan page.
 */
export async function GET(request: Request): Promise<Response> {
  await requireUser();

  const url = new URL(request.url);
  const dataSet = url.searchParams.get('dataSet') ?? '';
  if (
    !isPlanImportDataSetId(dataSet) ||
    planImportScopeFor(dataSet) !== 'strategic-plan'
  ) {
    return new Response('Unknown strategic-plan data set.', { status: 404 });
  }
  const format = url.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv';

  const plan = await getCurrentStrategicPlan();
  if (!plan) return new Response('No strategic plan yet.', { status: 404 });

  const fileName = planTemplateFileName(dataSet, format);
  const disposition = `attachment; filename="${fileName}"`;
  const { columns } = await listPlanImportRegistryFields(dataSet, plan.startFiscalYear);
  const options = { dataSet, fiscalYear: plan.startFiscalYear, ownerColumns: columns };

  if (format === 'csv') {
    return new Response(buildPlanCsvTemplate(options), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': disposition,
      },
    });
  }

  const bytes = await buildPlanXlsxTemplate(options);
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(
    new Blob([body], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    { headers: { 'Content-Disposition': disposition } },
  );
}
