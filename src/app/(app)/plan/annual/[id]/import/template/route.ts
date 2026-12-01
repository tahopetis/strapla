import { isPlanAnnualImportDataSetId } from '@/lib/plan-import/field-list';
import {
  buildPlanCsvTemplate,
  buildPlanXlsxTemplate,
  planTemplateFileName,
} from '@/lib/plan-import/template';
import { isRecordId } from '@/lib/record-id';
import { requireUser } from '@/server/auth/session';
import { listPlanImportRegistryFields } from '@/server/plan/plan-import-fields';
import { getPlanImportScene } from '@/server/plan/plan-import-queries';

export const dynamic = 'force-dynamic';

/**
 * Template download for the annual-plan data sets of the popup wizard (#110,
 * #129): the app-owned columns come from the declared field list, the
 * custom-field columns from the live registry, so an administrator-added field
 * appears without a code change. The template is generated for the annual plan's
 * fiscal year (example dates and the reason convention follow it). The strategic
 * initiative list has its own route under `/plan/strategic/import/template`.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await requireUser();

  const { id } = await params;
  if (!isRecordId(id)) return new Response('Annual plan not found.', { status: 404 });

  const url = new URL(request.url);
  const dataSet = url.searchParams.get('dataSet') ?? '';
  if (!isPlanAnnualImportDataSetId(dataSet)) {
    return new Response('Unknown plan data set.', { status: 404 });
  }
  const format = url.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'csv';

  const scene = await getPlanImportScene(id);
  if (!scene) return new Response('Annual plan not found.', { status: 404 });

  const fileName = planTemplateFileName(dataSet, format);
  const disposition = `attachment; filename="${fileName}"`;
  const { columns } = await listPlanImportRegistryFields(dataSet, scene.fiscalYear);
  const options = { dataSet, fiscalYear: scene.fiscalYear, ownerColumns: columns };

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
