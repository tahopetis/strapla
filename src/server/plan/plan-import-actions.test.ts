import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The plan-data import server action (#110, #129). One action, two scopes: the
 * data set is the discriminator. It validates the whole file and writes only on
 * the load intent, re-validating every parent from the wizard's wiring map. A
 * refused row writes nothing, and the ordering guard is per data set so the
 * programs → projects → allocations cycle can run. The database and the parser
 * are mocked at the module boundary; the pure planner runs for real.
 */

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  redirect: vi.fn(),
  getPlanImportScene: vi.fn(),
  getStrategicImportScene: vi.fn(),
  listPlanImportRegistryFields: vi.fn(),
  parsePlanImport: vi.fn(),
  writePlanImport: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/server/auth/session', () => ({ requireUser: mocks.requireUser }));
vi.mock('./plan-import-queries', () => ({
  getPlanImportScene: mocks.getPlanImportScene,
  getStrategicImportScene: mocks.getStrategicImportScene,
}));
vi.mock('./plan-import-fields', () => ({
  listPlanImportRegistryFields: mocks.listPlanImportRegistryFields,
}));
vi.mock('@/lib/plan-import/parse', () => ({ parsePlanImport: mocks.parsePlanImport }));
vi.mock('./plan-import-load', () => ({ writePlanImport: mocks.writePlanImport }));

import type { AnnualPlan, StrategicPlan } from '@/db/schema';
import {
  planImportGuardError,
  planImportSurfaceGuardError,
  type PlanImportSurfaceState,
} from '@/domain/plan-import';
import {
  PLAN_IMPORT_DATA_SET_ORDER,
  type PlanAnnualImportDataSetId,
} from '@/lib/plan-import/field-list';
import type { ParsedRow } from '@/lib/plan-import/parse';
import { planImportAction } from './plan-import-actions';
import type { PlanAnnualImportContext, PlanStrategicImportContext } from './plan-import-plan';
import type {
  PlanImportDataSetStatus,
  PlanImportScene,
  PlanStrategicImportScene,
} from './plan-import-queries';

const PLAN_ID = '11111111-1111-4111-8111-111111111111';
const ANNUAL_PLAN_ID = '22222222-2222-4222-8222-222222222222';
const SI_ID = '33333333-3333-4333-8333-333333333333';
const PROGRAM_ID = '44444444-4444-4444-8444-444444444444';

const ANNUAL_CONTEXT: PlanAnnualImportContext = {
  scope: 'annual-plan',
  annualPlanId: ANNUAL_PLAN_ID,
  fiscalYear: 2028,
  planStartFiscalYear: 2026,
  planEndFiscalYear: 2030,
  initiativeIdByCode: new Map([['SI-01', SI_ID]]),
  programsByCode: new Map([
    [
      'PRG-1',
      {
        id: PROGRAM_ID,
        code: 'PRG-1',
        fiscalYear: 2028,
        siId: SI_ID,
        annualPlanId: ANNUAL_PLAN_ID,
      },
    ],
  ]),
  targetProgramCodes: new Set(['PRG-1']),
  occupiedProgramCodes: new Set(['PRG-1']),
  existingProjectCodes: new Set<string>(),
  projectsByCode: new Map(),
  occupiedAllocationProjectCodes: new Set<string>(),
  occupiedRecurringOpsCodes: new Set<string>(),
  spendCategoryIdByName: new Map<string, string>(),
};

const STRATEGIC_CONTEXT: PlanStrategicImportContext = {
  scope: 'strategic-plan',
  strategicPlanId: PLAN_ID,
  occupiedInitiativeCodes: new Set<string>(),
};

const EMPTY_SURFACE: PlanImportSurfaceState = {
  fiscalYear: 2028,
  previousFiscalYear: 2027,
  previousAnnualPlanStatus: 'active',
  targetStatus: 'draft',
  liveProgramCount: 0,
  liveAllocationCount: 0,
  carryEntryCount: 0,
};

const PARENT_OPTIONS = {
  strategicInitiatives: [{ value: SI_ID, code: 'SI-01', label: 'SI-01 · Digital Workplace' }],
  annualPrograms: [{ value: PROGRAM_ID, code: 'PRG-1', label: 'PRG-1 · Platform' }],
};

function buildScene(
  options: {
    surface?: Partial<PlanImportSurfaceState>;
    strategicPlanStatus?: StrategicPlan['status'];
    context?: PlanAnnualImportContext;
  } = {},
): PlanImportScene {
  const surface: PlanImportSurfaceState = { ...EMPTY_SURFACE, ...options.surface };
  const dataSetStatus = {} as Record<PlanAnnualImportDataSetId, PlanImportDataSetStatus>;
  for (const dataSet of PLAN_IMPORT_DATA_SET_ORDER) {
    const message = planImportGuardError({ ...surface, dataSet });
    dataSetStatus[dataSet] = { available: message === null, message };
  }

  return {
    annualPlan: {
      id: ANNUAL_PLAN_ID,
      planId: PLAN_ID,
      fiscalYear: surface.fiscalYear,
      status: surface.targetStatus,
    } as AnnualPlan,
    strategicPlan: {
      id: PLAN_ID,
      status: options.strategicPlanStatus ?? 'active',
      startFiscalYear: 2026,
      endFiscalYear: 2030,
    } as StrategicPlan,
    previousAnnualPlan: null,
    fiscalYear: surface.fiscalYear,
    surface,
    guardError: planImportSurfaceGuardError(surface),
    dataSetStatus,
    parentOptions: PARENT_OPTIONS,
    context: options.context ?? ANNUAL_CONTEXT,
  };
}

function buildStrategicScene(
  options: {
    status?: StrategicPlan['status'];
    context?: PlanStrategicImportContext;
  } = {},
): PlanStrategicImportScene {
  return {
    strategicPlan: {
      id: PLAN_ID,
      status: options.status ?? 'draft',
      startFiscalYear: 2026,
      endFiscalYear: 2030,
    } as StrategicPlan,
    fiscalYear: 2026,
    guardError: options.status === 'active' || options.status === 'archived' ? 'blocked' : null,
    context: options.context ?? STRATEGIC_CONTEXT,
  };
}

function importForm(
  options: {
    annualPlanId?: string;
    strategicPlanId?: string;
    dataSet?: string;
    reference?: string;
    intent?: string;
    file?: File | null;
    selectedLines?: string;
    wiring?: string;
    returnTo?: string;
  } = {},
): FormData {
  const form = new FormData();
  if (options.annualPlanId !== undefined || options.strategicPlanId === undefined) {
    form.set('annualPlanId', options.annualPlanId ?? ANNUAL_PLAN_ID);
  }
  if (options.strategicPlanId !== undefined) {
    form.set('strategicPlanId', options.strategicPlanId);
  }
  form.set('dataSet', options.dataSet ?? 'annual-programs');
  form.set('reference', options.reference ?? 'LOAD-1');
  form.set('intent', options.intent ?? 'validate');
  const file =
    options.file === undefined ? new File(['code,name\n'], 'import.csv') : options.file;
  if (file) form.set('file', file);
  if (options.selectedLines !== undefined) form.set('selectedLines', options.selectedLines);
  if (options.wiring !== undefined) form.set('wiring', options.wiring);
  if (options.returnTo !== undefined) form.set('returnTo', options.returnTo);
  return form;
}

function programRow(
  overrides: Record<string, string | number | null> = {},
  line = 2,
): ParsedRow {
  return {
    line,
    values: {
      code: 'PRG-2',
      name: 'Second program',
      owner: null,
      intendedSiCode: 'SI-01',
      continuationProgramCode: null,
      capexBudget: 100,
      opexBudget: 50,
      notes: null,
      ...overrides,
    },
  };
}

function projectRow(overrides: Record<string, string | number | null> = {}): ParsedRow {
  return {
    line: 2,
    values: {
      code: 'PRJ-9',
      name: 'New project',
      externalReference: null,
      owner: null,
      description: null,
      startFiscalYear: 2028,
      endFiscalYear: 2029,
      allocatedBudgetFullLife: 1000,
      submittedPrice: null,
      finalDealPrice: null,
      intendedProgramCode: 'PRG-1',
      ijinDocumentNumber: null,
      ijinDocumentDate: null,
      ijinApprovedAmount: null,
      ijinApprover: null,
      ijinDocumentUrl: null,
      ijinNotes: null,
      ...overrides,
    },
  };
}

function allocationRow(overrides: Record<string, string | number | null> = {}): ParsedRow {
  return {
    line: 2,
    values: {
      projectCode: 'PRJ-OLD',
      allocationCapex: 300,
      allocationOpex: 120,
      notes: null,
      ...overrides,
    },
  };
}

function initiativeRow(overrides: Record<string, string | number | null> = {}): ParsedRow {
  return {
    line: 2,
    values: {
      code: 'SI-10',
      name: 'Digital service platform',
      owner: null,
      objective: null,
      envelopeCapex: 9_500_000_000,
      envelopeOpex: 3_000_000_000,
      notes: null,
      ...overrides,
    },
  };
}

const ALL_PROGRAM_PARENTS = JSON.stringify({ 2: SI_ID });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.requireUser.mockResolvedValue({ id: 'user-1', email: 'owner@example.test', name: 'Owner' });
  mocks.redirect.mockImplementation(() => {
    throw new Error('NEXT_REDIRECT');
  });
  mocks.getPlanImportScene.mockResolvedValue(buildScene());
  mocks.getStrategicImportScene.mockResolvedValue(buildStrategicScene());
  mocks.listPlanImportRegistryFields.mockResolvedValue({ columns: [], fields: [] });
  mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });
  mocks.writePlanImport.mockResolvedValue(1);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('planImportAction: annual-plan scene and ordering guards', () => {
  it('refuses an unknown annual plan', async () => {
    mocks.getPlanImportScene.mockResolvedValue(null);

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({ status: 'error', message: 'Annual plan not found.' });
    expect(mocks.parsePlanImport).not.toHaveBeenCalled();
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
  });

  it('refuses an archived strategic plan before reading the file', async () => {
    mocks.getPlanImportScene.mockResolvedValue(
      buildScene({ strategicPlanStatus: 'archived' }),
    );

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'error',
      message: 'The strategic plan is archived and read-only.',
    });
    expect(mocks.parsePlanImport).not.toHaveBeenCalled();
  });

  it('refuses a target annual plan that is not a draft', async () => {
    mocks.getPlanImportScene.mockResolvedValue(
      buildScene({ surface: { targetStatus: 'active' } }),
    );

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'error',
      message: 'Plan data can only be imported into a draft annual plan.',
    });
    expect(mocks.parsePlanImport).not.toHaveBeenCalled();
  });

  it('refuses when the previous fiscal year is already closed', async () => {
    mocks.getPlanImportScene.mockResolvedValue(
      buildScene({ surface: { previousAnnualPlanStatus: 'closed' } }),
    );

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'error',
      message:
        'FY2027 is closed. Import the FY2028 plan data before closing the previous fiscal year.',
    });
  });

  it('refuses when carry-over entries already target the year', async () => {
    mocks.getPlanImportScene.mockResolvedValue(
      buildScene({ surface: { carryEntryCount: 2 } }),
    );

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'error',
      message:
        'Carry-over entries already target FY2028. Import the plan data before the previous fiscal year is closed.',
    });
  });

  it('refuses a second programs load into a year that already has programs', async () => {
    mocks.getPlanImportScene.mockResolvedValue(
      buildScene({ surface: { liveProgramCount: 2 } }),
    );

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'error',
      message:
        'FY2028 already has 2 annual programs. The annual-programs load runs once, before the year has programs.',
    });
    expect(mocks.parsePlanImport).not.toHaveBeenCalled();
  });

  it('refuses a second allocations load into a year that already has allocations', async () => {
    mocks.getPlanImportScene.mockResolvedValue(
      buildScene({ surface: { liveAllocationCount: 1 } }),
    );

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'project-year-allocations' }),
    );

    expect(state).toEqual({
      status: 'error',
      message:
        'FY2028 already has 1 project year allocation. The project-year-allocations load runs once, before the year has allocations.',
    });
  });

  it('keeps the projects load open after the programs load', async () => {
    mocks.getPlanImportScene.mockResolvedValue(
      buildScene({ surface: { liveProgramCount: 2 } }),
    );
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [projectRow()] });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'projects' }),
    );

    expect(state).toMatchObject({ status: 'valid', dataSet: 'projects' });
    expect(mocks.parsePlanImport).toHaveBeenCalledTimes(1);
  });

  it('keeps the allocations load open after the programs load', async () => {
    const context: PlanAnnualImportContext = {
      ...ANNUAL_CONTEXT,
      projectsByCode: new Map([
        [
          'PRJ-OLD',
          {
            id: 'project-old',
            code: 'PRJ-OLD',
            startFiscalYear: 2027,
            endFiscalYear: 2029,
            originatingProgramId: PROGRAM_ID,
            siId: SI_ID,
          },
        ],
      ]),
      existingProjectCodes: new Set(['PRJ-OLD']),
    };
    mocks.getPlanImportScene.mockResolvedValue(
      buildScene({ surface: { liveProgramCount: 4 }, context }),
    );
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [allocationRow()] });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'project-year-allocations' }),
    );

    expect(state).toMatchObject({
      status: 'valid',
      dataSet: 'project-year-allocations',
    });
  });
});

describe('planImportAction: strategic-plan scope', () => {
  it('validates the initiative list against the strategic scene', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [initiativeRow()] });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'strategic-initiatives', strategicPlanId: PLAN_ID }),
    );

    expect(state).toEqual({
      status: 'valid',
      dataSet: 'strategic-initiatives',
      reference: 'LOAD-1',
      rows: [
        {
          line: 2,
          code: 'SI-10',
          name: 'Digital service platform',
          intendedParent: null,
          derivedParent: null,
        },
      ],
    });
    expect(mocks.getPlanImportScene).not.toHaveBeenCalled();
  });

  it('refuses a strategic plan that is not a draft', async () => {
    mocks.getStrategicImportScene.mockResolvedValue(buildStrategicScene({ status: 'active' }));

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'strategic-initiatives', strategicPlanId: PLAN_ID }),
    );

    expect(state).toEqual({
      status: 'error',
      message: 'Strategic initiatives can only be imported into a draft strategic plan.',
    });
    expect(mocks.parsePlanImport).not.toHaveBeenCalled();
  });

  it('refuses an unknown strategic plan', async () => {
    mocks.getStrategicImportScene.mockResolvedValue(null);

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'strategic-initiatives', strategicPlanId: PLAN_ID }),
    );

    expect(state).toEqual({ status: 'error', message: 'Strategic plan not found.' });
  });

  it('writes the initiative list and redirects to the strategic plan', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [initiativeRow()] });

    await expect(
      planImportAction(
        { status: 'idle' },
        importForm({
          dataSet: 'strategic-initiatives',
          strategicPlanId: PLAN_ID,
          intent: 'load',
          selectedLines: '[2]',
          wiring: '{}',
        }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(mocks.writePlanImport).toHaveBeenCalledTimes(1);
    const [, , userId, reason] = mocks.writePlanImport.mock.calls[0] as [
      { dataSet: string },
      unknown[],
      string,
      string,
    ];
    expect(userId).toBe('user-1');
    expect(reason).toBe('Plan data — FY2026 import / LOAD-1');
    const target = String(mocks.redirect.mock.calls[0]?.[0]);
    expect(target).toContain('/plan/strategic?message=');
    expect(decodeURIComponent(target)).toContain(
      'Imported 1 strategic initiative for FY2026.',
    );
  });
});

describe('planImportAction: file checks', () => {
  it('requires a file once the guard passes', async () => {
    const state = await planImportAction({ status: 'idle' }, importForm({ file: null }));

    expect(state).toEqual({
      status: 'error',
      message: 'Choose a CSV or XLSX file to import.',
    });
    expect(mocks.parsePlanImport).not.toHaveBeenCalled();
  });

  it('refuses a file larger than 10 MB', async () => {
    const file = new File(['x'], 'big.csv');
    Object.defineProperty(file, 'size', { value: 10 * 1024 * 1024 + 1 });

    const state = await planImportAction({ status: 'idle' }, importForm({ file }));

    expect(state).toEqual({ status: 'error', message: 'The file is larger than 10 MB.' });
    expect(mocks.parsePlanImport).not.toHaveBeenCalled();
  });

  it('refuses a file with no bytes', async () => {
    const state = await planImportAction(
      { status: 'idle' },
      importForm({ file: new File([], 'empty.csv') }),
    );

    expect(state).toEqual({
      status: 'error',
      message: 'Choose a CSV or XLSX file to import.',
    });
  });
});

describe('planImportAction: form schema', () => {
  it('refuses an unknown data set', async () => {
    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'allocations' }),
    );

    expect(state).toEqual({ status: 'error', message: 'Choose a plan data set.' });
    expect(mocks.getPlanImportScene).not.toHaveBeenCalled();
  });

  it('requires a load reason', async () => {
    const state = await planImportAction(
      { status: 'idle' },
      importForm({ reference: '' }),
    );

    expect(state).toEqual({ status: 'error', message: 'Load reason is required.' });
    expect(mocks.getPlanImportScene).not.toHaveBeenCalled();
  });

  it('requires a known annual plan id for an annual data set', async () => {
    const state = await planImportAction(
      { status: 'idle' },
      importForm({ annualPlanId: 'not-a-uuid' }),
    );

    expect(state).toEqual({ status: 'error', message: 'The record id is invalid.' });
  });

  it('requires a known strategic plan id for the initiative list', async () => {
    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'strategic-initiatives', strategicPlanId: 'not-a-uuid' }),
    );

    expect(state).toEqual({ status: 'error', message: 'The record id is invalid.' });
  });
});

describe('planImportAction: validate first', () => {
  it('returns every parser error and writes nothing', async () => {
    mocks.parsePlanImport.mockResolvedValue({
      ok: false,
      errors: [
        { line: 3, column: 'Code', message: 'Code is required.' },
        { line: 5, column: 'Capex budget', message: 'Capex budget is required.' },
      ],
    });

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'invalid',
      dataSet: 'annual-programs',
      reference: 'LOAD-1',
      errors: [
        { line: 3, column: 'Code', message: 'Code is required.' },
        { line: 5, column: 'Capex budget', message: 'Capex budget is required.' },
      ],
    });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
  });

  it('returns every planner error and writes nothing', async () => {
    mocks.parsePlanImport.mockResolvedValue({
      ok: true,
      rows: [programRow({ capexBudget: -1 })],
    });

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'invalid',
      dataSet: 'annual-programs',
      reference: 'LOAD-1',
      errors: [
        {
          line: 2,
          column: 'Capex budget',
          message: 'Capex budget must be a whole, non-negative number.',
        },
      ],
    });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
  });

  it('returns a dry-run verdict with the rows to wire, and writes nothing', async () => {
    mocks.parsePlanImport.mockResolvedValue({
      ok: true,
      rows: [programRow(), programRow({ code: 'PRG-3', name: 'Third program' })],
    });

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'valid',
      dataSet: 'annual-programs',
      reference: 'LOAD-1',
      rows: [
        {
          line: 2,
          code: 'PRG-2',
          name: 'Second program',
          intendedParent: 'SI-01',
          derivedParent: null,
        },
        {
          line: 2,
          code: 'PRG-3',
          name: 'Third program',
          intendedParent: 'SI-01',
          derivedParent: null,
        },
      ],
    });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('does not need a parent during a validation', async () => {
    // #129: the template carries the list only. An unwired file validates and
    // the parent is chosen in the wizard's third step.
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [projectRow()] });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'projects' }),
    );

    expect(state).toMatchObject({ status: 'valid', dataSet: 'projects' });
  });

  it('shows the derived program of an allocation during a validation', async () => {
    const context: PlanAnnualImportContext = {
      ...ANNUAL_CONTEXT,
      projectsByCode: new Map([
        [
          'PRJ-OLD',
          {
            id: 'project-old',
            code: 'PRJ-OLD',
            startFiscalYear: 2027,
            endFiscalYear: 2029,
            originatingProgramId: PROGRAM_ID,
            siId: SI_ID,
          },
        ],
      ]),
    };
    mocks.getPlanImportScene.mockResolvedValue(buildScene({ context }));
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [allocationRow()] });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'project-year-allocations' }),
    );

    expect(state).toMatchObject({
      status: 'valid',
      rows: [{ line: 2, code: 'PRJ-OLD', derivedParent: 'PRG-1' }],
    });
  });

  it('uses the registry custom fields when planning the load', async () => {
    const fields = [
      {
        column: 'deliveryNote',
        label: 'Delivery note',
        definition: {
          id: 'field-1',
          entityType: 'annual_program',
          name: 'Delivery note',
          key: 'deliveryNote',
          type: 'text',
          required: false,
          description: '',
          example: '',
          position: 0,
        },
      },
    ];
    mocks.listPlanImportRegistryFields.mockResolvedValue({ columns: [], fields });
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });

    await planImportAction({ status: 'idle' }, importForm());

    expect(mocks.listPlanImportRegistryFields).toHaveBeenCalledWith(
      'annual-programs',
      2028,
    );
    expect(mocks.parsePlanImport).toHaveBeenCalledWith(
      expect.objectContaining({ dataSet: 'annual-programs', ownerColumns: [] }),
    );
  });
});

describe('planImportAction: load with the wiring map', () => {
  it('refuses a commit without the ticked lines', async () => {
    const state = await planImportAction(
      { status: 'idle' },
      importForm({ intent: 'load', selectedLines: '[]', wiring: '{}' }),
    );

    expect(state).toEqual({ status: 'error', message: 'Tick at least one row to import.' });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
  });

  it('refuses a selection that does not match the submitted file', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({
        intent: 'load',
        selectedLines: '[9]',
        wiring: ALL_PROGRAM_PARENTS,
      }),
    );

    expect(state).toEqual({
      status: 'error',
      message: 'The import selection does not match the file. Validate it again.',
    });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
  });

  it('refuses a commit whose row has no parent', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({
        intent: 'load',
        selectedLines: '[2]',
        wiring: '{}',
      }),
    );

    expect(state).toEqual({
      status: 'invalid',
      dataSet: 'annual-programs',
      reference: 'LOAD-1',
      errors: [
        {
          line: 2,
          column: 'Strategic initiative',
          message: 'Strategic initiative is required. Choose it in the wiring step.',
        },
      ],
    });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
  });

  it('refuses a parent id that is not in the plan', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({
        intent: 'load',
        selectedLines: '[2]',
        wiring: JSON.stringify({ 2: 'si-missing' }),
      }),
    );

    expect(state).toMatchObject({
      status: 'invalid',
      errors: [
        {
          line: 2,
          column: 'Strategic initiative',
          message: 'The selected strategic initiative does not exist in this plan.',
        },
      ],
    });
  });

  it('reports a malformed selection or wiring payload', async () => {
    const selection = await planImportAction(
      { status: 'idle' },
      importForm({ intent: 'load', selectedLines: 'nope', wiring: '{}' }),
    );
    expect(selection).toEqual({
      status: 'error',
      message: 'The import selection could not be read. Validate the file again.',
    });

    const wiring = await planImportAction(
      { status: 'idle' },
      importForm({ intent: 'load', selectedLines: '[2]', wiring: 'nope' }),
    );
    expect(wiring).toEqual({
      status: 'error',
      message: 'The import wiring could not be read. Validate the file again.',
    });
  });

  it('writes the wired records in one transaction and redirects with the count', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });
    mocks.writePlanImport.mockResolvedValue(1);

    await expect(
      planImportAction(
        { status: 'idle' },
        importForm({
          intent: 'load',
          selectedLines: '[2]',
          wiring: ALL_PROGRAM_PARENTS,
        }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(mocks.writePlanImport).toHaveBeenCalledTimes(1);
    const [plan, fields, userId, reason] = mocks.writePlanImport.mock.calls[0] as [
      { dataSet: string },
      unknown[],
      string,
      string,
    ];
    expect(plan.dataSet).toBe('annual-programs');
    expect(fields).toEqual([]);
    expect(userId).toBe('user-1');
    expect(reason).toBe('Plan data — FY2028 import / LOAD-1');
    expect(mocks.redirect).toHaveBeenCalledTimes(1);
    const target = new URL(String(mocks.redirect.mock.calls[0]?.[0]), 'http://strapla.test');
    expect(target.pathname).toBe(`/plan/annual/${ANNUAL_PLAN_ID}`);
    expect(target.searchParams.get('tab')).toBe('overview');
    expect(target.searchParams.get('message')).toBe('Imported 1 annual program for FY2028.');
  });

  it('returns to the submitted tab, filters and page after an annual-plan import', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });
    mocks.writePlanImport.mockResolvedValue(1);

    await expect(
      planImportAction(
        { status: 'idle' },
        importForm({
          intent: 'load',
          selectedLines: '[2]',
          wiring: ALL_PROGRAM_PARENTS,
          returnTo: `/plan/annual/${ANNUAL_PLAN_ID}?tab=programs&programs.q=second&programs.page=2`,
        }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    const target = new URL(String(mocks.redirect.mock.calls[0]?.[0]), 'http://strapla.test');
    expect(target.pathname).toBe(`/plan/annual/${ANNUAL_PLAN_ID}`);
    expect(target.searchParams.get('tab')).toBe('programs');
    expect(target.searchParams.get('programs.q')).toBe('second');
    expect(target.searchParams.get('programs.page')).toBe('2');
    expect(target.searchParams.get('message')).toBe('Imported 1 annual program for FY2028.');
  });

  it('writes only the ticked lines, so a partial file can be imported', async () => {
    mocks.parsePlanImport.mockResolvedValue({
      ok: true,
      rows: [programRow(), programRow({ code: 'PRG-3' }, 5)],
    });
    mocks.writePlanImport.mockResolvedValue(1);

    await expect(
      planImportAction(
        { status: 'idle' },
        importForm({
          intent: 'load',
          selectedLines: '[2]',
          wiring: JSON.stringify({ 2: SI_ID, 5: SI_ID }),
        }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    const [plan] = mocks.writePlanImport.mock.calls[0] as [{ programs: Array<{ values: { code: string } }> }];
    expect(plan.programs.map((entry) => entry.values.code)).toEqual(['PRG-2']);
  });

  it('pluralises the created count', async () => {
    mocks.parsePlanImport.mockResolvedValue({
      ok: true,
      rows: [programRow(), programRow({ code: 'PRG-3' })],
    });
    mocks.writePlanImport.mockResolvedValue(2);

    await expect(
      planImportAction(
        { status: 'idle' },
        importForm({
          intent: 'load',
          selectedLines: '[2]',
          wiring: ALL_PROGRAM_PARENTS,
        }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(decodeURIComponent(String(mocks.redirect.mock.calls[0]?.[0]))).toContain(
      'Imported 2 annual programs for FY2028.',
    );
  });

  it('names the project noun', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [projectRow()] });

    await expect(
      planImportAction(
        { status: 'idle' },
        importForm({
          dataSet: 'projects',
          intent: 'load',
          selectedLines: '[2]',
          wiring: JSON.stringify({ 2: PROGRAM_ID }),
        }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(decodeURIComponent(String(mocks.redirect.mock.calls[0]?.[0]))).toContain(
      'Imported 1 project for FY2028.',
    );
  });

  it('reports a write failure as an error state, not a verdict', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });
    mocks.writePlanImport.mockRejectedValue(new Error('database is down'));

    const state = await planImportAction(
      { status: 'idle' },
      importForm({
        intent: 'load',
        selectedLines: '[2]',
        wiring: ALL_PROGRAM_PARENTS,
      }),
    );

    expect(state).toEqual({
      status: 'error',
      message: 'Something went wrong. Please try again.',
    });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('reports a parse crash as an error state', async () => {
    mocks.parsePlanImport.mockRejectedValue(new Error('boom'));

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'error',
      message: 'Something went wrong. Please try again.',
    });
  });
});
