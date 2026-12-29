import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getAnnualPlanReport: vi.fn(),
  getBudgetVsActualReport: vi.fn(),
  getProjectRegisterReport: vi.fn(),
  getSiFiveYearReport: vi.fn(),
}));

vi.mock('./report-queries', () => ({
  getAnnualPlanReport: mocks.getAnnualPlanReport,
  getBudgetVsActualReport: mocks.getBudgetVsActualReport,
  getProjectRegisterReport: mocks.getProjectRegisterReport,
  getSiFiveYearReport: mocks.getSiFiveYearReport,
}));

import type {
  AnnualPlanProgramRow,
  AnnualPlanReport,
  BudgetVsActualReport,
} from './report-queries';
import { buildReportDocument } from './report-tables';

const PLAN_ID = '11111111-1111-4111-8111-111111111111';
const PLAN_NAME = 'IT Strategic Plan';

function programRow(overrides: Partial<AnnualPlanProgramRow> = {}): AnnualPlanProgramRow {
  return {
    programId: 'program-1',
    fiscalYear: 2027,
    planStatus: 'closed',
    programCode: 'PRG-2027-001',
    programName: 'Workplace Modernisation 2027',
    programOwner: 'Head of IT',
    siCode: 'SI-01',
    siName: 'Digital Workplace',
    corrected: false,
    capexBudget: 1000,
    opexBudget: 200,
    revisionCapex: 0,
    revisionOpex: 0,
    effectiveCapexBudget: 1000,
    effectiveOpexBudget: 200,
    carryInCapex: 0,
    carryInOpex: 0,
    allocatedCapex: 0,
    allocatedOpex: 0,
    commitmentCapex: 0,
    commitmentOpex: 0,
    spendCapex: 0,
    spendOpex: 0,
    crossYearCapex: 0,
    crossYearOpex: 0,
    priorOpeningCapex: 0,
    priorOpeningOpex: 0,
    postCloseReserveCapex: 0,
    postCloseReserveOpex: 0,
    availableCapex: 1000,
    availableOpex: 200,
    unallocatedCapex: 1000,
    unallocatedOpex: 200,
    overCapex: false,
    overOpex: false,
    ...overrides,
  };
}

function annualReport(programs: AnnualPlanProgramRow[]): AnnualPlanReport {
  return {
    programs,
    recurringOps: [],
    totals: {
      capexBudget: 0,
      opexBudget: 0,
      revisionCapex: 0,
      revisionOpex: 0,
      effectiveCapexBudget: 0,
      effectiveOpexBudget: 0,
      carryInCapex: 0,
      carryInOpex: 0,
      allocatedCapex: 0,
      allocatedOpex: 0,
      unallocatedCapex: 0,
      unallocatedOpex: 0,
      recurringOpexBudget: 0,
      recurringCarryInOpex: 0,
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('report exports — annual program owner (#165)', () => {
  it('exports the Owner column and reads a blank owner as Unassigned', async () => {
    const programs = [
      programRow(),
      programRow({
        programId: 'program-2',
        programCode: 'PRG-2027-002',
        programName: 'Unassigned programme',
        programOwner: null,
      }),
    ];
    mocks.getAnnualPlanReport.mockResolvedValue(annualReport(programs));

    const document = await buildReportDocument('annual-plan', PLAN_ID, PLAN_NAME);
    const table = document.tables.find((candidate) => candidate.name === 'Annual programs');
    expect(table).toBeDefined();
    expect(table?.columns.map((column) => column.header)).toEqual(
      expect.arrayContaining(['Program name', 'Owner']),
    );
    expect(table?.rows.map((row) => row.owner)).toEqual(['Head of IT', 'Unassigned']);
  });

  it('exports the Owner column on budget versus actual program and post-close rows', async () => {
    const rows = [
      programRow({ postCloseReserveCapex: 50 }),
      programRow({
        programId: 'program-2',
        programCode: 'PRG-2027-002',
        programName: 'Unassigned programme',
        programOwner: null,
      }),
    ];
    const report: BudgetVsActualReport = {
      rows: rows.map((row) => ({
        programId: row.programId,
        fiscalYear: row.fiscalYear,
        siCode: row.siCode,
        siName: row.siName,
        programCode: row.programCode,
        programName: row.programName,
        programOwner: row.programOwner,
        corrected: row.corrected,
        capexAvailable: row.availableCapex,
        opexAvailable: row.availableOpex,
        carryInCapex: row.carryInCapex,
        carryInOpex: row.carryInOpex,
        allocatedCapex: row.allocatedCapex,
        allocatedOpex: row.allocatedOpex,
        commitmentCapex: row.commitmentCapex,
        commitmentOpex: row.commitmentOpex,
        spendCapex: row.spendCapex,
        spendOpex: row.spendOpex,
        settlementCapex: row.crossYearCapex,
        settlementOpex: row.crossYearOpex,
        priorOpeningCapex: row.priorOpeningCapex,
        priorOpeningOpex: row.priorOpeningOpex,
        postCloseReserveCapex: row.postCloseReserveCapex,
        postCloseReserveOpex: row.postCloseReserveOpex,
        unallocatedCapex: row.unallocatedCapex,
        unallocatedOpex: row.unallocatedOpex,
        overCapex: row.overCapex,
        overOpex: row.overOpex,
      })),
      totals: {
        capexAvailable: 0,
        opexAvailable: 0,
        carryInCapex: 0,
        carryInOpex: 0,
        allocatedCapex: 0,
        allocatedOpex: 0,
        commitmentCapex: 0,
        commitmentOpex: 0,
        spendCapex: 0,
        spendOpex: 0,
        unallocatedCapex: 0,
        unallocatedOpex: 0,
        settlementCapex: 0,
        settlementOpex: 0,
        priorOpeningCapex: 0,
        priorOpeningOpex: 0,
        postCloseReserveCapex: 0,
        postCloseReserveOpex: 0,
      },
    };
    mocks.getBudgetVsActualReport.mockResolvedValue(report);

    const document = await buildReportDocument('budget-vs-actual', PLAN_ID, PLAN_NAME);
    const main = document.tables.find((candidate) => candidate.name === 'Budget versus actual');
    const postClose = document.tables.find(
      (candidate) => candidate.name === 'Post-close adjustments',
    );
    expect(main?.columns.map((column) => column.header)).toContain('Owner');
    expect(main?.rows.map((row) => row.owner)).toEqual(['Head of IT', 'Unassigned']);
    expect(postClose?.rows.map((row) => row.owner)).toEqual(['Head of IT']);
  });
});
