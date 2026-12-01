/**
 * The ordering guards of the recurring plan-data import (#110).
 *
 * A new fiscal year's plan data is built through a fixed cycle: import the
 * annual programs, then the new projects, then the project year allocations,
 * then close the previous fiscal year, and only then activate the target year.
 * The import is therefore only meaningful while the target annual plan is a
 * draft, the previous year is not yet closed, and no carry-over entries already
 * target the year.
 *
 * The cycle means the surface must stay open across the three loads, so the
 * empty-year rule is per data set: the programs load only needs an empty program
 * list, the allocations load only an empty allocation list, and the projects
 * load has no occupancy rule at all (it refers to the programs the first load
 * created; a duplicate project code is a row error). `projects` is therefore
 * available as soon as the surface checks pass.
 *
 * This module is framework-free so the page, the server action and the tests all
 * read the same refusal, and it returns the first refusal only, in this order:
 * surface checks first (draft, previous close, carry entries), then the
 * submitted data set's own occupancy.
 */

import type { PlanAnnualImportDataSetId } from '@/lib/plan-import/field-list';

/** The lifecycle status of an annual plan, as the guard needs it. */
export type PlanImportAnnualStatus = 'draft' | 'active' | 'closed';

/** The lifecycle status of the strategic plan, as the initiative guard needs it. */
export type PlanImportStrategicStatus = 'draft' | 'active' | 'archived';

/** The checks that block every data set of the import surface. */
export type PlanImportSurfaceState = {
  fiscalYear: number;
  /** FY - 1 when that annual plan exists in the same strategic plan, else null. */
  previousFiscalYear: number | null;
  previousAnnualPlanStatus: PlanImportAnnualStatus | null;
  targetStatus: PlanImportAnnualStatus;
  /** Not-voided annual programs in the target year. */
  liveProgramCount: number;
  /** Not-voided project year allocations in the target year. */
  liveAllocationCount: number;
  /** Carry-over entries whose target annual plan is this one. */
  carryEntryCount: number;
};

function plural(count: number, singular: string): string {
  return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

/**
 * The refusals that block the whole import surface for this annual plan, or null
 * when the cycle may continue. A draft target, an open previous year and a year
 * without carry-over entries are the preconditions of every data set.
 */
export function planImportSurfaceGuardError(state: PlanImportSurfaceState): string | null {
  if (state.targetStatus !== 'draft') {
    return 'Plan data can only be imported into a draft annual plan.';
  }

  if (
    state.previousFiscalYear !== null &&
    state.previousAnnualPlanStatus === 'closed'
  ) {
    return `FY${state.previousFiscalYear} is closed. Import the FY${state.fiscalYear} plan data before closing the previous fiscal year.`;
  }

  if (state.carryEntryCount > 0) {
    return `Carry-over entries already target FY${state.fiscalYear}. Import the plan data before the previous fiscal year is closed.`;
  }

  return null;
}

/**
 * The refusal that blocks the submitted data set, or null when it may run. The
 * surface checks come first because they block every data set; only then does
 * the submitted data set's own occupancy rule apply, so a year that already has
 * programs still accepts the allocations load and vice versa.
 */
export function planImportGuardError(
  input: PlanImportSurfaceState & { dataSet: PlanAnnualImportDataSetId },
): string | null {
  const surfaceError = planImportSurfaceGuardError(input);
  if (surfaceError !== null) return surfaceError;

  if (input.dataSet === 'annual-programs' && input.liveProgramCount > 0) {
    return `FY${input.fiscalYear} already has ${plural(
      input.liveProgramCount,
      'annual program',
    )}. The annual-programs load runs once, before the year has programs.`;
  }

  if (input.dataSet === 'project-year-allocations' && input.liveAllocationCount > 0) {
    return `FY${input.fiscalYear} already has ${plural(
      input.liveAllocationCount,
      'project year allocation',
    )}. The project-year-allocations load runs once, before the year has allocations.`;
  }

  return null;
}

/**
 * The refusal that blocks the strategic-initiatives data set, or null when the
 * plan is a draft (#129). The initiative list is the plan's own content, so the
 * gate is the lifecycle: an active plan is frozen and an archived one is
 * read-only. There is no role check and no activation guard.
 */
export function planImportStrategicGuardError(
  status: PlanImportStrategicStatus,
): string | null {
  if (status === 'draft') return null;
  if (status === 'archived') return 'The strategic plan is archived and read-only.';
  return 'Strategic initiatives can only be imported into a draft strategic plan.';
}
