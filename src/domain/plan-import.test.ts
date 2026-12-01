import { describe, expect, it } from 'vitest';
import {
  planImportGuardError,
  planImportStrategicGuardError,
  planImportSurfaceGuardError,
  type PlanImportSurfaceState,
} from './plan-import';

/**
 * The plan-data import ordering guards (issue #110). The messages are asserted
 * verbatim because the docs and the user guide quote them. The cycle matters:
 * the empty-year rule is per data set, so the programs load cannot close the
 * surface the projects and allocations loads still need.
 */

const EMPTY: PlanImportSurfaceState = {
  fiscalYear: 2028,
  previousFiscalYear: 2027,
  previousAnnualPlanStatus: 'active',
  targetStatus: 'draft',
  liveProgramCount: 0,
  liveAllocationCount: 0,
  carryEntryCount: 0,
};

function surface(overrides: Partial<PlanImportSurfaceState> = {}): PlanImportSurfaceState {
  return { ...EMPTY, ...overrides };
}

const DATA_SETS = [
  'annual-programs',
  'projects',
  'project-year-allocations',
] as const;

describe('planImportSurfaceGuardError', () => {
  it('allows an empty draft year whose previous year is still open', () => {
    expect(planImportSurfaceGuardError(surface())).toBeNull();
  });

  it('allows an unknown previous year and a draft previous year', () => {
    expect(
      planImportSurfaceGuardError(
        surface({ previousFiscalYear: null, previousAnnualPlanStatus: null }),
      ),
    ).toBeNull();
    expect(
      planImportSurfaceGuardError(surface({ previousAnnualPlanStatus: 'draft' })),
    ).toBeNull();
  });

  it('refuses a target that is not a draft', () => {
    const message = 'Plan data can only be imported into a draft annual plan.';
    expect(planImportSurfaceGuardError(surface({ targetStatus: 'active' }))).toBe(message);
    expect(planImportSurfaceGuardError(surface({ targetStatus: 'closed' }))).toBe(message);
  });

  it('refuses when the previous fiscal year is closed, naming both years', () => {
    expect(
      planImportSurfaceGuardError(
        surface({ previousAnnualPlanStatus: 'closed', previousFiscalYear: 2027 }),
      ),
    ).toBe(
      'FY2027 is closed. Import the FY2028 plan data before closing the previous fiscal year.',
    );
  });

  it('refuses when carry-over entries already target the year', () => {
    expect(planImportSurfaceGuardError(surface({ carryEntryCount: 2 }))).toBe(
      'Carry-over entries already target FY2028. Import the plan data before the previous fiscal year is closed.',
    );
  });

  it('is not affected by occupancy: that is the per-data-set guard', () => {
    expect(
      planImportSurfaceGuardError(surface({ liveProgramCount: 3, liveAllocationCount: 4 })),
    ).toBeNull();
  });

  it('reports only the first refusal, in surface order', () => {
    const everything: PlanImportSurfaceState = {
      fiscalYear: 2028,
      previousFiscalYear: 2027,
      previousAnnualPlanStatus: 'closed',
      targetStatus: 'active',
      liveProgramCount: 4,
      liveAllocationCount: 5,
      carryEntryCount: 6,
    };
    expect(planImportSurfaceGuardError(everything)).toBe(
      'Plan data can only be imported into a draft annual plan.',
    );
    expect(planImportSurfaceGuardError({ ...everything, targetStatus: 'draft' })).toBe(
      'FY2027 is closed. Import the FY2028 plan data before closing the previous fiscal year.',
    );
    expect(
      planImportSurfaceGuardError({
        ...everything,
        targetStatus: 'draft',
        previousAnnualPlanStatus: 'active',
      }),
    ).toContain('Carry-over entries already target FY2028');
  });
});

describe('planImportGuardError', () => {
  it('allows every data set in an empty draft year', () => {
    for (const dataSet of DATA_SETS) {
      expect(planImportGuardError({ ...surface(), dataSet })).toBeNull();
    }
  });

  it('keeps the whole surface closed when a surface check fails', () => {
    for (const dataSet of DATA_SETS) {
      expect(planImportGuardError({ ...surface({ targetStatus: 'active' }), dataSet })).toBe(
        'Plan data can only be imported into a draft annual plan.',
      );
      expect(
        planImportGuardError({
          ...surface({ previousAnnualPlanStatus: 'closed' }),
          dataSet,
        }),
      ).toContain('is closed.');
      expect(
        planImportGuardError({ ...surface({ carryEntryCount: 1 }), dataSet }),
      ).toContain('Carry-over entries already target');
    }
  });

  it('refuses the programs load once the year has programs, pluralising the count', () => {
    expect(
      planImportGuardError({ ...surface({ liveProgramCount: 1 }), dataSet: 'annual-programs' }),
    ).toBe(
      'FY2028 already has 1 annual program. The annual-programs load runs once, before the year has programs.',
    );
    expect(
      planImportGuardError({ ...surface({ liveProgramCount: 3 }), dataSet: 'annual-programs' }),
    ).toBe(
      'FY2028 already has 3 annual programs. The annual-programs load runs once, before the year has programs.',
    );
  });

  it('refuses the allocations load once the year has allocations, pluralising the count', () => {
    expect(
      planImportGuardError({
        ...surface({ liveAllocationCount: 1 }),
        dataSet: 'project-year-allocations',
      }),
    ).toBe(
      'FY2028 already has 1 project year allocation. The project-year-allocations load runs once, before the year has allocations.',
    );
    expect(
      planImportGuardError({
        ...surface({ liveAllocationCount: 2 }),
        dataSet: 'project-year-allocations',
      }),
    ).toBe(
      'FY2028 already has 2 project year allocations. The project-year-allocations load runs once, before the year has allocations.',
    );
  });

  it('never occupancy-blocks the projects load', () => {
    expect(
      planImportGuardError({
        ...surface({ liveProgramCount: 5, liveAllocationCount: 6 }),
        dataSet: 'projects',
      }),
    ).toBeNull();
  });

  it('does not let one data set block another', () => {
    // After the programs load, the allocations load must still be possible.
    expect(
      planImportGuardError({
        ...surface({ liveProgramCount: 4 }),
        dataSet: 'project-year-allocations',
      }),
    ).toBeNull();
    // And an allocation load does not close the programs load.
    expect(
      planImportGuardError({
        ...surface({ liveAllocationCount: 2 }),
        dataSet: 'annual-programs',
      }),
    ).toBeNull();
  });

  it('applies the occupancy check after the surface checks', () => {
    expect(
      planImportGuardError({
        ...surface({
          previousAnnualPlanStatus: 'closed',
          liveProgramCount: 2,
        }),
        dataSet: 'annual-programs',
      }),
    ).toBe(
      'FY2027 is closed. Import the FY2028 plan data before closing the previous fiscal year.',
    );
  });
});

describe('planImportStrategicGuardError', () => {
  it('allows a draft strategic plan', () => {
    expect(planImportStrategicGuardError('draft')).toBeNull();
  });

  it('refuses an active plan: the initiative list is frozen', () => {
    expect(planImportStrategicGuardError('active')).toBe(
      'Strategic initiatives can only be imported into a draft strategic plan.',
    );
  });

  it('refuses an archived plan as read-only', () => {
    expect(planImportStrategicGuardError('archived')).toBe(
      'The strategic plan is archived and read-only.',
    );
  });
});
