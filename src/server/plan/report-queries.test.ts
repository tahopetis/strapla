import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  loadExecutionAggregates: vi.fn(),
  loadCorrectionMarkers: vi.fn(),
  getRevisionDeltasForEntities: vi.fn(),
}));

vi.mock('@/db/client', () => ({ getDb: mocks.getDb }));
vi.mock('./execution-aggregates', () => ({
  loadExecutionAggregates: mocks.loadExecutionAggregates,
}));
vi.mock('./correction-queries', () => ({
  loadCorrectionMarkers: mocks.loadCorrectionMarkers,
}));
vi.mock('./revision-queries', () => ({
  getRevisionDeltasForEntities: mocks.getRevisionDeltasForEntities,
}));

import { getAnnualPlanReport, getBudgetVsActualReport } from './report-queries';

const PLAN_ID = '11111111-1111-4111-8111-111111111111';

function queryChain(rows: unknown[]) {
  const chain = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    leftJoin: vi.fn(() => chain),
    where: vi.fn(() => chain),
    orderBy: vi.fn(() => Promise.resolve(rows)),
    then: (
      onFulfilled: (value: unknown[]) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => Promise.resolve(rows).then(onFulfilled, onRejected),
  };
  return chain;
}

function programRow(overrides: Record<string, unknown> = {}) {
  return {
    fiscalYear: 2027,
    planStatus: 'closed',
    programCode: 'PRG-2027-001',
    programName: 'Workplace Modernisation 2027',
    programOwner: 'Head of IT',
    siCode: 'SI-01',
    siName: 'Digital Workplace',
    capexBudget: 1000,
    opexBudget: 200,
    carryInCapex: 0,
    carryInOpex: 0,
    programId: 'program-1',
    ...overrides,
  };
}

function annualPlanDatabase(
  programs: unknown[],
  recurringOps: unknown[] = [],
  allocations: unknown[] = [],
) {
  const select = vi
    .fn()
    .mockReturnValueOnce(queryChain(programs))
    .mockReturnValueOnce(queryChain(allocations))
    .mockReturnValueOnce(queryChain(recurringOps));
  mocks.getDb.mockReturnValue({ select });
  return select;
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.loadExecutionAggregates.mockResolvedValue({
    byProgram: new Map(),
    byRecurringItem: new Map(),
    bySi: new Map(),
    byProject: new Map(),
  });
  mocks.loadCorrectionMarkers.mockResolvedValue({
    programs: new Set<string>(),
    recurringItems: new Set<string>(),
    projects: new Set<string>(),
    initiatives: new Set<string>(),
    corrected: new Set<string>(),
  });
  mocks.getRevisionDeltasForEntities.mockResolvedValue({
    byProgram: new Map(),
    byAllocation: new Map(),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('getAnnualPlanReport — program owner (#165)', () => {
  it('carries the raw annual program owner on each program row', async () => {
    annualPlanDatabase([
      programRow(),
      programRow({
        programId: 'program-2',
        programCode: 'PRG-2027-002',
        programName: 'Unassigned programme',
        programOwner: null,
      }),
    ]);

    const report = await getAnnualPlanReport(PLAN_ID);

    expect(report.programs.map((row) => row.programOwner)).toEqual(['Head of IT', null]);
    expect(report.programs[0]).toMatchObject({
      programCode: 'PRG-2027-001',
      programName: 'Workplace Modernisation 2027',
      programOwner: 'Head of IT',
    });
  });

  it('maps the owner into the budget-versus-actual program rows unchanged', async () => {
    annualPlanDatabase([
      programRow(),
      programRow({ programId: 'program-2', programOwner: null }),
    ]);

    const report = await getBudgetVsActualReport(PLAN_ID);

    expect(report.rows.map((row) => row.programOwner)).toEqual(['Head of IT', null]);
  });
});
