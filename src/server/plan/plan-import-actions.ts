'use server';

import { planImportFormSchema } from '@/domain/inputs';
import { planImportGuardError } from '@/domain/plan-import';
import { parseFormResult } from '@/lib/form-state';
import {
  planImportLoadReason,
  type PlanImportDataSetId,
} from '@/lib/plan-import/field-list';
import { parsePlanImport, type ParsedRow } from '@/lib/plan-import/parse';
import { actionUser, describeError, finishWith } from '@/server/actions/common';
import { listPlanImportRegistryFields } from './plan-import-fields';
import { writePlanImport } from './plan-import-load';
import { planPlanImport } from './plan-import-plan';
import { getPlanImportScene } from './plan-import-queries';
import type { PlanImportState } from './plan-import-types';

/**
 * The recurring plan-data import action (#110).
 *
 * Validate first, write second: the whole file is parsed and planned before
 * anything is written, so a single bad row returns every error and writes
 * nothing. Only a later submission with `intent=load` writes the planned data
 * set in one transaction, one audit entry per record, and redirects with the
 * created count. The ordering guard refuses a year that is not still empty and
 * a previous year that is already closed, before the file is even opened.
 */

const MAX_FILE_BYTES = 10 * 1024 * 1024;

const DATA_SET_NOUNS: Record<PlanImportDataSetId, { one: string; many: string }> = {
  'annual-programs': { one: 'annual program', many: 'annual programs' },
  projects: { one: 'project', many: 'projects' },
  'project-year-allocations': {
    one: 'project year allocation',
    many: 'project year allocations',
  },
};

function errorState(message: string): PlanImportState {
  return { status: 'error', message };
}

/** A short description of what the dry run would create, at most ten rows. */
function previewRows(
  dataSet: PlanImportDataSetId,
  rows: readonly ParsedRow[],
): string[] {
  return rows.slice(0, 10).map((row) => {
    if (dataSet === 'project-year-allocations') {
      return `${row.line}: ${String(row.values.projectCode ?? '—')}`;
    }
    return `${row.line}: ${String(row.values.code ?? '—')} — ${String(
      row.values.name ?? '—',
    )}`;
  });
}

/** The redirect target written by the annual-plan page route. */
function importPath(annualPlanId: string): string {
  return `/plan/annual/${annualPlanId}/import`;
}

export async function planImportAction(
  _previous: PlanImportState,
  formData: FormData,
): Promise<PlanImportState> {
  const user = await actionUser();

  const form = parseFormResult(planImportFormSchema, formData);
  if (!form.ok) {
    return errorState(
      form.formError ?? Object.values(form.fieldErrors)[0] ?? 'Check the import form.',
    );
  }
  const { annualPlanId, dataSet, reference, intent } = form.data;

  const scene = await getPlanImportScene(annualPlanId);
  if (!scene) return errorState('Annual plan not found.');
  if (scene.strategicPlan.status === 'archived') {
    return errorState('The strategic plan is archived and read-only.');
  }

  // The surface checks (draft target, previous year open, no carry entries) run
  // first inside the guard; only then does the submitted data set answer for its
  // own occupancy. The other data sets stay open, which is what makes the
  // programs → projects → allocations cycle possible.
  const guardError = planImportGuardError({ ...scene.surface, dataSet });
  if (guardError) return errorState(guardError);

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return errorState('Choose a CSV or XLSX file to import.');
  }
  if (file.size > MAX_FILE_BYTES) return errorState('The file is larger than 10 MB.');

  const registry = await listPlanImportRegistryFields(dataSet, scene.fiscalYear);

  let parsed;
  try {
    parsed = await parsePlanImport({
      dataSet,
      bytes: new Uint8Array(await file.arrayBuffer()),
      ownerColumns: registry.columns,
    });
  } catch (error) {
    return errorState(describeError(error));
  }
  if (!parsed.ok) {
    return { status: 'invalid', dataSet, reference, errors: parsed.errors };
  }

  let planned;
  try {
    planned = planPlanImport(dataSet, parsed.rows, scene.context, registry.fields);
  } catch (error) {
    return errorState(describeError(error));
  }
  if (planned.errors.length > 0 || !planned.plan) {
    return { status: 'invalid', dataSet, reference, errors: planned.errors };
  }

  if (intent !== 'load') {
    return {
      status: 'valid',
      dataSet,
      reference,
      rowCount: parsed.rows.length,
      preview: previewRows(dataSet, parsed.rows),
    };
  }

  const reason = planImportLoadReason(scene.fiscalYear, reference);
  let created: number;
  try {
    created = await writePlanImport(planned.plan, registry.fields, user.id, reason);
  } catch (error) {
    return errorState(describeError(error));
  }

  const noun = created === 1 ? DATA_SET_NOUNS[dataSet].one : DATA_SET_NOUNS[dataSet].many;
  finishWith(
    importPath(annualPlanId),
    `Imported ${created} ${noun} for FY${scene.fiscalYear}.`,
  );
}
