import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The plan-data import server action (#110). It validates the whole file and
 * writes only on the load intent; a refused row writes nothing, and the ordering
 * guard is per data set so the programs → projects → allocations cycle can run.
 * The database and the parser are mocked at the module boundary.
 */

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  redirect: vi.fn(),
  getPlanImportScene: vi.fn(),
  listPlanImportRegistryFields: vi.fn(),
  parsePlanImport: vi.fn(),
  writePlanImport: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/server/auth/session', () => ({ requireUser: mocks.requireUser }));
vi.mock('./plan-import-queries', () => ({
  getPlanImportScene: mocks.getPlanImportScene,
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
import type { PlanImportDataSetId } from '@/lib/plan-import/field-list';
import type { ParsedRow } from '@/lib/plan-import/parse';
import { planImportAction } from './plan-import-actions';
import type { PlanImportContext } from './plan-import-plan';
import type { PlanImportScene } from './plan-import-queries';

const PLAN_ID = '11111111-1111-4111-8111-111111111111';
const ANNUAL_PLAN_ID = '22222222-2222-4222-8222-222222222222';
const SI_ID = '33333333-3333-4333-8333-333333333333';

const CONTEXT: PlanImportContext = {
  annualPlanId: ANNUAL_PLAN_ID,
  fiscalYear: 2028,
  planStartFiscalYear: 2026,
  planEndFiscalYear: 2030,
  initiativeIdByCode: new Map([['SI-01', SI_ID]]),
  programsByCode: new Map([
    [
      'PRG-1',
      {
        id: 'program-1',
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

function buildScene(options: {
  surface?: Partial<PlanImportSurfaceState>;
  strategicPlanStatus?: StrategicPlan['status'];
  context?: PlanImportContext;
} = {}): PlanImportScene {
  const surface: PlanImportSurfaceState = { ...EMPTY_SURFACE, ...options.surface };
  const dataSetStatus = {} as PlanImportScene['dataSetStatus'];
  for (const dataSet of [
    'annual-programs',
    'projects',
    'project-year-allocations',
  ] as PlanImportDataSetId[]) {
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
    context: options.context ?? CONTEXT,
  };
}

function importForm(
  options: {
    annualPlanId?: string;
    dataSet?: string;
    reference?: string;
    intent?: string;
    file?: File | null;
  } = {},
): FormData {
  const form = new FormData();
  form.set('annualPlanId', options.annualPlanId ?? ANNUAL_PLAN_ID);
  form.set('dataSet', options.dataSet ?? 'annual-programs');
  form.set('reference', options.reference ?? 'LOAD-1');
  form.set('intent', options.intent ?? 'validate');
  const file =
    options.file === undefined ? new File(['code,name\n'], 'programs.csv') : options.file;
  if (file) form.set('file', file);
  return form;
}

function programRow(overrides: Record<string, string | number | null> = {}): ParsedRow {
  return {
    line: 2,
    values: {
      code: 'PRG-2',
      name: 'Second program',
      siCode: 'SI-01',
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
      programCode: 'PRG-1',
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
      programCode: 'PRG-1',
      allocationCapex: 300,
      allocationOpex: 120,
      notes: null,
      ...overrides,
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.requireUser.mockResolvedValue({ id: 'user-1', email: 'owner@example.test', name: 'Owner' });
  mocks.redirect.mockImplementation(() => {
    throw new Error('NEXT_REDIRECT');
  });
  mocks.getPlanImportScene.mockResolvedValue(buildScene());
  mocks.listPlanImportRegistryFields.mockResolvedValue({ columns: [], fields: [] });
  mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });
  mocks.writePlanImport.mockResolvedValue(1);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('planImportAction: scene and ordering guards', () => {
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

    expect(state).toMatchObject({ status: 'valid', dataSet: 'projects', rowCount: 1 });
    expect(mocks.parsePlanImport).toHaveBeenCalledTimes(1);
  });

  it('keeps the allocations load open after the programs load', async () => {
    const context: PlanImportContext = {
      ...CONTEXT,
      projectsByCode: new Map([
        [
          'PRJ-OLD',
          {
            id: 'project-old',
            code: 'PRJ-OLD',
            startFiscalYear: 2027,
            endFiscalYear: 2029,
            originatingProgramId: 'program-1',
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
      rowCount: 1,
    });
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
      importForm({ dataSet: 'recurring-ops' }),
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

  it('requires a known annual plan id', async () => {
    const state = await planImportAction(
      { status: 'idle' },
      importForm({ annualPlanId: 'not-a-uuid' }),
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
        { line: 5, column: 'Capex budget (Rp)', message: 'Capex budget (Rp) is required.' },
      ],
    });

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'invalid',
      dataSet: 'annual-programs',
      reference: 'LOAD-1',
      errors: [
        { line: 3, column: 'Code', message: 'Code is required.' },
        { line: 5, column: 'Capex budget (Rp)', message: 'Capex budget (Rp) is required.' },
      ],
    });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
  });

  it('returns every planner error and writes nothing', async () => {
    mocks.parsePlanImport.mockResolvedValue({
      ok: true,
      rows: [programRow({ siCode: 'SI-99' })],
    });

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'invalid',
      dataSet: 'annual-programs',
      reference: 'LOAD-1',
      errors: [
        {
          line: 2,
          column: 'Strategic initiative code',
          message: 'Strategic initiative SI-99 does not exist in this plan.',
        },
      ],
    });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
  });

  it('returns a dry-run verdict and writes nothing', async () => {
    mocks.parsePlanImport.mockResolvedValue({
      ok: true,
      rows: [programRow(), programRow({ code: 'PRG-3', name: 'Third program' })],
    });

    const state = await planImportAction({ status: 'idle' }, importForm());

    expect(state).toEqual({
      status: 'valid',
      dataSet: 'annual-programs',
      reference: 'LOAD-1',
      rowCount: 2,
      preview: ['2: PRG-2 — Second program', '2: PRG-3 — Third program'],
    });
    expect(mocks.writePlanImport).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('previews an allocation by its project code', async () => {
    const context: PlanImportContext = {
      ...CONTEXT,
      projectsByCode: new Map([
        [
          'PRJ-OLD',
          {
            id: 'project-old',
            code: 'PRJ-OLD',
            startFiscalYear: 2027,
            endFiscalYear: 2029,
            originatingProgramId: 'program-1',
            siId: SI_ID,
          },
        ],
      ]),
    };
    mocks.getPlanImportScene.mockResolvedValue(buildScene({ context }));
    mocks.parsePlanImport.mockResolvedValue({
      ok: true,
      rows: [allocationRow({ projectCode: 'PRJ-OLD' })],
    });

    const state = await planImportAction(
      { status: 'idle' },
      importForm({ dataSet: 'project-year-allocations' }),
    );

    expect(state).toEqual({
      status: 'valid',
      dataSet: 'project-year-allocations',
      reference: 'LOAD-1',
      rowCount: 1,
      preview: ['2: PRJ-OLD'],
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

describe('planImportAction: load', () => {
  it('writes the planned records in one transaction and redirects with the count', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [programRow()] });
    mocks.writePlanImport.mockResolvedValue(1);

    await expect(
      planImportAction({ status: 'idle' }, importForm({ intent: 'load' })),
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
    const target = String(mocks.redirect.mock.calls[0]?.[0]);
    expect(target).toContain(`/plan/annual/${ANNUAL_PLAN_ID}/import?message=`);
    expect(decodeURIComponent(target)).toContain(
      'Imported 1 annual program for FY2028.',
    );
  });

  it('pluralises the created count', async () => {
    mocks.parsePlanImport.mockResolvedValue({
      ok: true,
      rows: [programRow(), programRow({ code: 'PRG-3' })],
    });
    mocks.writePlanImport.mockResolvedValue(2);

    await expect(
      planImportAction({ status: 'idle' }, importForm({ intent: 'load' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(decodeURIComponent(String(mocks.redirect.mock.calls[0]?.[0]))).toContain(
      'Imported 2 annual programs for FY2028.',
    );
  });

  it('names the project noun', async () => {
    mocks.parsePlanImport.mockResolvedValue({ ok: true, rows: [projectRow()] });

    await expect(
      planImportAction({ status: 'idle' }, importForm({ dataSet: 'projects', intent: 'load' })),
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
      importForm({ intent: 'load' }),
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
