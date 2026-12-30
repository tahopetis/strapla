'use server';

import { planImportFormSchema } from '@/domain/inputs';
import { planImportGuardError, planImportStrategicGuardError } from '@/domain/plan-import';
import { safeAnnualPlanReturnTo } from '@/lib/annual-plan-tabs';
import { parseFormResult } from '@/lib/form-state';
import { MAX_IMPORT_FILE_BYTES } from '@/lib/import/limits';
import {
  isPlanAnnualImportDataSetId,
  planImportLoadReason,
  planImportScopeFor,
  type PlanImportDataSetId,
} from '@/lib/plan-import/field-list';
import { parsePlanImport } from '@/lib/plan-import/parse';
import { PlanImportWiringError, decodePlanImportSelection } from '@/lib/plan-import/wiring';
import { actionUser, describeError, finishWith } from '@/server/actions/common';
import { listPlanImportRegistryFields } from './plan-import-fields';
import { writePlanImport } from './plan-import-load';
import {
  planPlanImport,
  type PlanImportContext,
  type PlanImportPlanOptions,
} from './plan-import-plan';
import { getPlanImportScene, getStrategicImportScene } from './plan-import-queries';
import type { PlanImportState } from './plan-import-types';

/**
 * The recurring plan-data import action (#110, #129).
 *
 * One action, two scopes: the data set itself discriminates them. The strategic
 * initiative list is scoped to a draft strategic plan; annual programs, projects
 * and project year allocations are scoped to a draft annual plan. The wizard's
 * third step posts the same file again together with the ticked lines and the
 * parent id of each one, and this action re-parses, re-plans and re-validates
 * every parent before writing. Nothing is written when a row has no parent.
 *
 * Validate first, write second: the whole file is parsed and planned before
 * anything is written, so a single bad row returns every error and writes
 * nothing. Only a later submission with `intent=load` writes the selected rows
 * in one transaction, one audit entry per record, and redirects with the created
 * count.
 */

const DATA_SET_NOUNS: Record<PlanImportDataSetId, { one: string; many: string }> = {
  'strategic-initiatives': { one: 'strategic initiative', many: 'strategic initiatives' },
  'annual-programs': { one: 'annual program', many: 'annual programs' },
  projects: { one: 'project', many: 'projects' },
  'project-year-allocations': {
    one: 'project year allocation',
    many: 'project year allocations',
  },
  'recurring-ops': { one: 'recurring ops item', many: 'recurring ops items' },
};

function errorState(message: string): PlanImportState {
  return { status: 'error', message };
}

/** The redirect target after a load: the page of the plan the records belong to. */
function importPath(
  scope: ReturnType<typeof planImportScopeFor>,
  annualPlanId: string | undefined,
  returnTo: FormDataEntryValue | null,
): string {
  return scope === 'strategic-plan'
    ? '/plan/strategic'
    : safeAnnualPlanReturnTo(returnTo, annualPlanId ?? '', 'overview');
}

/** Loads the scope's scene, enforcing its lifecycle guard and returning its context. */
async function guardScene(
  dataSet: PlanImportDataSetId,
  annualPlanId: string | undefined,
  strategicPlanId: string | undefined,
): Promise<
  | { ok: true; fiscalYear: number; context: PlanImportContext }
  | { ok: false; state: PlanImportState }
> {
  if (isPlanAnnualImportDataSetId(dataSet)) {
    if (!annualPlanId) return { ok: false, state: errorState('The record id is invalid.') };

    const scene = await getPlanImportScene(annualPlanId);
    if (!scene) return { ok: false, state: errorState('Annual plan not found.') };
    if (scene.strategicPlan.status === 'archived') {
      return { ok: false, state: errorState('The strategic plan is archived and read-only.') };
    }

    // The surface checks (draft target, previous year open, no carry entries)
    // run first inside the guard; only then does the submitted data set answer
    // for its own occupancy. The other data sets stay open, which is what makes
    // the programs → projects → allocations cycle possible.
    const guardError = planImportGuardError({ ...scene.surface, dataSet });
    if (guardError) return { ok: false, state: errorState(guardError) };
    return { ok: true, fiscalYear: scene.fiscalYear, context: scene.context };
  }

  if (!strategicPlanId) return { ok: false, state: errorState('The record id is invalid.') };
  const scene = await getStrategicImportScene(strategicPlanId);
  if (!scene) return { ok: false, state: errorState('Strategic plan not found.') };
  const guardError = planImportStrategicGuardError(scene.strategicPlan.status);
  if (guardError) return { ok: false, state: errorState(guardError) };
  return { ok: true, fiscalYear: scene.fiscalYear, context: scene.context };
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
  const { dataSet, reference, intent } = form.data;
  const scope = planImportScopeFor(dataSet);

  const scene = await guardScene(dataSet, form.data.annualPlanId, form.data.strategicPlanId);
  if (!scene.ok) return scene.state;
  const { fiscalYear, context } = scene;

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return errorState('Choose a CSV or XLSX file to import.');
  }
  if (file.size > MAX_IMPORT_FILE_BYTES) return errorState('The file is larger than 10 MB.');

  const registry = await listPlanImportRegistryFields(dataSet, fiscalYear);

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

  // The commit carries the selection and the wiring; a dry run does not need
  // them yet, which is exactly what makes the parent columns optional there.
  let options: PlanImportPlanOptions = {};
  if (intent === 'load') {
    let selection;
    try {
      selection = decodePlanImportSelection(form.data.selectedLines, form.data.wiring);
    } catch (error) {
      if (error instanceof PlanImportWiringError) return errorState(error.message);
      return errorState(describeError(error));
    }
    if (selection.lines.size === 0) {
      return errorState('Tick at least one row to import.');
    }
    // A ticked line must still exist in the submitted file: the commit re-posts
    // the file, and a swapped file would otherwise write a different row.
    const fileLines = new Set(parsed.rows.map((row) => row.line));
    if ([...selection.lines].some((line) => !fileLines.has(line))) {
      return errorState('The import selection does not match the file. Validate it again.');
    }
    options = { load: { wiring: selection.parents, selectedLines: selection.lines } };
  }

  let planned;
  try {
    planned = planPlanImport(dataSet, parsed.rows, context, registry.fields, options);
  } catch (error) {
    return errorState(describeError(error));
  }
  if (planned.errors.length > 0 || (intent === 'load' && !planned.plan)) {
    return { status: 'invalid', dataSet, reference, errors: planned.errors };
  }

  if (intent !== 'load') {
    return { status: 'valid', dataSet, reference, rows: planned.rows };
  }

  const reason = planImportLoadReason(fiscalYear, reference);
  let created: number;
  try {
    created = await writePlanImport(planned.plan!, registry.fields, user.id, reason);
  } catch (error) {
    return errorState(describeError(error));
  }

  const noun = created === 1 ? DATA_SET_NOUNS[dataSet].one : DATA_SET_NOUNS[dataSet].many;
  finishWith(
    importPath(scope, form.data.annualPlanId, formData.get('returnTo')),
    `Imported ${created} ${noun} for FY${fiscalYear}.`,
  );
}
