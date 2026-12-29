import { describe, expect, it } from 'vitest';
import type { ComponentAmounts } from '@/domain/revisions';
import {
  buildDivisionReport,
  type DivisionAllocationRecord,
  type DivisionProjectRecord,
  type DivisionProgramRecord,
  type DivisionRecurringRecord,
  type DivisionReport,
  type DivisionReportInput,
} from '@/domain/division-report';
import { UNASSIGNED_OWNER_LABEL } from '@/domain/owner';
import { emptyExecutionTotals, type ExecutionTotals } from './execution-aggregates';
import {
  divisionExportTables,
  documentNote,
  REPORT_CORRECTION_NOTE,
  REPORT_TITLES,
} from './report-tables';

/**
 * Unit tests for the division report (#167): grouping by trimmed,
 * case-insensitive owner across record types, Unassigned last, component
 * independence, effective revisions, program-owner versus project-owner
 * attribution, the corrected-after-close marker and the export tables.
 */

function execution(overrides: Partial<ExecutionTotals>): ExecutionTotals {
  return { ...emptyExecutionTotals(), ...overrides };
}

function program(
  overrides: Partial<DivisionProgramRecord> & Pick<DivisionProgramRecord, 'id' | 'fiscalYear'>,
): DivisionProgramRecord {
  return {
    owner: null,
    capexBudget: 0,
    opexBudget: 0,
    carryInCapex: 0,
    carryInOpex: 0,
    ...overrides,
  };
}

function project(
  id: string,
  owner: string | null,
  status: 'active' | 'cancelled' = 'active',
): DivisionProjectRecord {
  return { id, owner, status };
}

function allocation(
  overrides: Partial<DivisionAllocationRecord> &
    Pick<DivisionAllocationRecord, 'id' | 'projectId' | 'programId' | 'fiscalYear'>,
): DivisionAllocationRecord {
  return { allocationCapex: 0, allocationOpex: 0, ...overrides };
}

function recurring(
  overrides: Partial<DivisionRecurringRecord> &
    Pick<DivisionRecurringRecord, 'id' | 'fiscalYear'>,
): DivisionRecurringRecord {
  return { owner: null, opexBudget: 0, carryInOpex: 0, ...overrides };
}

function deltas(entries: Record<string, ComponentAmounts>): Map<string, ComponentAmounts> {
  return new Map(Object.entries(entries));
}

function reportInput(overrides: Partial<DivisionReportInput>): DivisionReportInput {
  return {
    programs: [],
    projects: [],
    allocations: [],
    recurringOps: [],
    execution: {
      byProgram: new Map<string, ExecutionTotals>(),
      byAllocation: new Map<string, ExecutionTotals>(),
      byRecurringItem: new Map<string, ExecutionTotals>(),
    },
    ...overrides,
  };
}

describe('buildDivisionReport grouping', () => {
  it('trims and groups owners case-insensitively across all record types, with one canonical spelling', () => {
    const report = buildDivisionReport(
      reportInput({
        programs: [
          program({
            id: 'p1',
            fiscalYear: 2027,
            owner: ' Finance ',
            capexBudget: 1_000,
            opexBudget: 200,
          }),
          program({
            id: 'p2',
            fiscalYear: 2028,
            owner: 'finance',
            capexBudget: 500,
            opexBudget: 100,
          }),
          program({ id: 'p3', fiscalYear: 2027, owner: 'Ops', capexBudget: 300 }),
          program({ id: 'p4', fiscalYear: 2027, owner: '   ', capexBudget: 50, opexBudget: 25 }),
          program({ id: 'p5', fiscalYear: 2028, owner: null, capexBudget: 10, opexBudget: 5 }),
        ],
        projects: [
          project('pr1', ' Finance '),
          project('pr2', 'Ops'),
          project('pr3', '  '),
        ],
        allocations: [
          allocation({
            id: 'a1',
            projectId: 'pr1',
            programId: 'p1',
            fiscalYear: 2027,
            allocationCapex: 100,
            allocationOpex: 20,
          }),
          allocation({
            id: 'a2',
            projectId: 'pr2',
            programId: 'p3',
            fiscalYear: 2027,
            allocationCapex: 50,
          }),
          allocation({
            id: 'a3',
            projectId: 'pr3',
            programId: 'p4',
            fiscalYear: 2027,
            allocationCapex: 10,
          }),
        ],
        recurringOps: [
          recurring({ id: 'r1', fiscalYear: 2027, owner: 'FINANCE', opexBudget: 400, carryInOpex: 50 }),
          recurring({ id: 'r2', fiscalYear: 2028, owner: 'ops', opexBudget: 100 }),
          recurring({ id: 'r3', fiscalYear: 2027, owner: null, opexBudget: 60 }),
        ],
      }),
    );

    expect(report.budgetOwned.map((row) => [row.owner, row.fiscalYear])).toEqual([
      ['Finance', 2027],
      ['Finance', 2028],
      ['Ops', 2027],
      ['Ops', 2028],
      [UNASSIGNED_OWNER_LABEL, 2027],
      [UNASSIGNED_OWNER_LABEL, 2028],
    ]);
    expect(report.projectsRun.map((row) => [row.owner, row.fiscalYear])).toEqual([
      ['Finance', 2027],
      ['Ops', 2027],
      [UNASSIGNED_OWNER_LABEL, 2027],
    ]);

    const finance2027 = report.budgetOwned[0]!;
    expect(finance2027.programs.capex).toMatchObject({
      effectiveBudget: 1_000,
      available: 1_000,
      allocated: 100,
      unallocated: 900,
    });
    expect(finance2027.programs.opex).toMatchObject({
      effectiveBudget: 200,
      available: 200,
      allocated: 20,
      unallocated: 180,
    });
    // Annual programs and recurring ops of the same owner and year share one row.
    expect(finance2027.recurringOps).toEqual({
      budget: 400,
      carryIn: 50,
      committed: 0,
      spent: 0,
      remaining: 450,
    });

    const unassigned2027 = report.budgetOwned.find(
      (row) => row.owner === UNASSIGNED_OWNER_LABEL && row.fiscalYear === 2027,
    )!;
    expect(unassigned2027.programs.capex.effectiveBudget).toBe(50);
    expect(unassigned2027.recurringOps.budget).toBe(60);
    expect(report.totals.budgetOwned.programs.capex.effectiveBudget).toBe(1_860);
    expect(report.totals.projectsRun.capex.allocated).toBe(160);
  });

  it('breaks a canonical-spelling tie lexically and orders years ascending per owner', () => {
    const report = buildDivisionReport(
      reportInput({
        programs: [
          program({ id: 'p-it', fiscalYear: 2028, owner: 'it' }),
          program({ id: 'p-IT', fiscalYear: 2027, owner: 'IT' }),
        ],
      }),
    );

    expect(report.budgetOwned.map((row) => [row.owner, row.fiscalYear])).toEqual([
      ['IT', 2027],
      ['IT', 2028],
    ]);
  });
});

describe('buildDivisionReport component arithmetic', () => {
  it('applies revisions per component and never nets capex against opex', () => {
    const report = buildDivisionReport(
      reportInput({
        programs: [
          program({
            id: 'p1',
            fiscalYear: 2027,
            owner: 'Alpha',
            capexBudget: 1_000,
            opexBudget: 500,
            carryInCapex: 100,
            carryInOpex: 50,
          }),
        ],
        projects: [project('pr1', 'Runner')],
        allocations: [
          allocation({
            id: 'a1',
            projectId: 'pr1',
            programId: 'p1',
            fiscalYear: 2027,
            allocationCapex: 350,
            allocationOpex: 200,
          }),
        ],
        programDeltas: deltas({
          p1: { capex: -200, opex: 100 },
        }),
        allocationDeltas: deltas({
          a1: { capex: -50, opex: 20 },
        }),
        execution: {
          byProgram: new Map([
            [
              'p1',
              execution({
                commitmentCapex: 60,
                openCommitmentCapex: 40,
                spendCapex: 50,
                currentSpendCapex: 20,
                commitmentOpex: 100,
                openCommitmentOpex: 70,
                spendOpex: 40,
                currentSpendOpex: 30,
              }),
            ],
          ]),
          byAllocation: new Map([
            [
              'a1',
              execution({
                commitmentCapex: 60,
                openCommitmentCapex: 40,
                spendCapex: 50,
                currentSpendCapex: 20,
                commitmentOpex: 100,
                openCommitmentOpex: 70,
                spendOpex: 40,
                currentSpendOpex: 30,
              }),
            ],
          ]),
          byRecurringItem: new Map(),
        },
        recurringOps: [
          recurring({
            id: 'r1',
            fiscalYear: 2027,
            owner: 'Alpha',
            opexBudget: 400,
            carryInOpex: 60,
          }),
        ],
      }),
    );

    const row = report.budgetOwned[0]!;
    // effective = initial + revision; available = effective + carry-in.
    expect(row.programs.capex).toEqual({
      effectiveBudget: 800,
      carryIn: 100,
      available: 900,
      allocated: 300,
      unallocated: 600,
      committed: 60,
      spent: 50,
      // Open commitments and current-year spend only: cross-year / prior-year
      // portions are excluded from remaining, but spent stays actual spend.
      remaining: 840,
    });
    expect(row.programs.opex).toEqual({
      effectiveBudget: 600,
      carryIn: 50,
      available: 650,
      allocated: 220,
      unallocated: 430,
      committed: 100,
      spent: 40,
      remaining: 550,
    });

    const projectsRun = report.projectsRun[0]!;
    expect(projectsRun.capex).toEqual({
      allocated: 300,
      committed: 60,
      spent: 50,
    });
    expect(projectsRun.opex).toEqual({
      allocated: 220,
      committed: 100,
      spent: 40,
    });

    // Recurring ops is opex-only: a stray capex execution figure is ignored and
    // the remaining uses available minus open commitments minus current spend.
    const recurringReport = buildDivisionReport(
      reportInput({
        recurringOps: [
          recurring({
            id: 'r1',
            fiscalYear: 2027,
            owner: 'Alpha',
            opexBudget: 400,
            carryInOpex: 60,
          }),
        ],
        execution: {
          byProgram: new Map(),
          byAllocation: new Map(),
          byRecurringItem: new Map([
            [
              'r1',
              execution({
                commitmentCapex: 999,
                spendCapex: 888,
                commitmentOpex: 120,
                openCommitmentOpex: 80,
                spendOpex: 70,
                currentSpendOpex: 50,
              }),
            ],
          ]),
        },
      }),
    );
    expect(recurringReport.budgetOwned[0]!.recurringOps).toEqual({
      budget: 400,
      carryIn: 60,
      committed: 120,
      spent: 70,
      remaining: 330,
    });
  });

  it('sums live totals across owner and fiscal-year rows', () => {
    const report = buildDivisionReport(
      reportInput({
        programs: [
          program({
            id: 'p1',
            fiscalYear: 2027,
            owner: 'Alpha',
            capexBudget: 100,
            opexBudget: 20,
            carryInCapex: 10,
            carryInOpex: 5,
          }),
          program({
            id: 'p2',
            fiscalYear: 2028,
            owner: 'Beta',
            capexBudget: 200,
            opexBudget: 40,
            carryInCapex: 20,
            carryInOpex: 10,
          }),
        ],
        projects: [project('pr1', 'Runner')],
        allocations: [
          allocation({
            id: 'a1',
            projectId: 'pr1',
            programId: 'p1',
            fiscalYear: 2027,
            allocationCapex: 30,
            allocationOpex: 7,
          }),
          allocation({
            id: 'a2',
            projectId: 'pr1',
            programId: 'p2',
            fiscalYear: 2028,
            allocationCapex: 60,
            allocationOpex: 9,
          }),
        ],
        recurringOps: [
          recurring({ id: 'r1', fiscalYear: 2027, owner: 'Alpha', opexBudget: 15, carryInOpex: 2 }),
        ],
      }),
    );

    expect(report.totals.budgetOwned.programs.capex).toEqual({
      effectiveBudget: 300,
      carryIn: 30,
      available: 330,
      allocated: 90,
      unallocated: 240,
      committed: 0,
      spent: 0,
      remaining: 330,
    });
    expect(report.totals.budgetOwned.programs.opex).toEqual({
      effectiveBudget: 60,
      carryIn: 15,
      available: 75,
      allocated: 16,
      unallocated: 59,
      committed: 0,
      spent: 0,
      remaining: 75,
    });
    expect(report.totals.budgetOwned.recurringOps).toEqual({
      budget: 15,
      carryIn: 2,
      committed: 0,
      spent: 0,
      remaining: 17,
    });
    expect(report.totals.projectsRun.capex).toEqual({
      allocated: 90,
      committed: 0,
      spent: 0,
    });
    expect(report.totals.projectsRun.opex).toEqual({
      allocated: 16,
      committed: 0,
      spent: 0,
    });
  });
});

describe('buildDivisionReport cancelled projects', () => {
  it('excludes a cancelled project and its allocations from both tables and program consumption', () => {
    const report = buildDivisionReport(
      reportInput({
        programs: [
          program({
            id: 'p1',
            fiscalYear: 2027,
            owner: 'Alpha',
            capexBudget: 1_000,
            opexBudget: 500,
          }),
        ],
        projects: [
          project('pr1', 'Runner', 'active'),
          project('pr2', 'Cancelled Runner', 'cancelled'),
        ],
        allocations: [
          allocation({
            id: 'a1',
            projectId: 'pr1',
            programId: 'p1',
            fiscalYear: 2027,
            allocationCapex: 100,
            allocationOpex: 20,
          }),
          allocation({
            id: 'a2',
            projectId: 'pr2',
            programId: 'p1',
            fiscalYear: 2027,
            allocationCapex: 200,
            allocationOpex: 80,
          }),
        ],
        execution: {
          byProgram: new Map([
            [
              'p1',
              execution({
                commitmentCapex: 40,
                openCommitmentCapex: 25,
                spendCapex: 30,
                currentSpendCapex: 15,
                commitmentOpex: 20,
                openCommitmentOpex: 10,
                spendOpex: 12,
                currentSpendOpex: 8,
              }),
            ],
          ]),
          byAllocation: new Map([
            [
              'a1',
              execution({
                commitmentCapex: 15,
                openCommitmentCapex: 10,
                spendCapex: 10,
                currentSpendCapex: 5,
                commitmentOpex: 5,
                openCommitmentOpex: 2,
                spendOpex: 4,
                currentSpendOpex: 2,
              }),
            ],
            [
              'a2',
              execution({
                commitmentCapex: 25,
                openCommitmentCapex: 15,
                spendCapex: 20,
                currentSpendCapex: 10,
                commitmentOpex: 15,
                openCommitmentOpex: 8,
                spendOpex: 8,
                currentSpendOpex: 6,
              }),
            ],
          ]),
          byRecurringItem: new Map(),
        },
      }),
    );

    // Only the active allocation counts in both tables.
    expect(report.budgetOwned).toHaveLength(1);
    expect(report.budgetOwned[0]!.owner).toBe('Alpha');
    expect(report.budgetOwned[0]!.programs.capex).toMatchObject({
      allocated: 100,
      unallocated: 900,
      committed: 15,
      spent: 10,
      remaining: 985,
    });
    expect(report.budgetOwned[0]!.programs.opex).toMatchObject({
      allocated: 20,
      unallocated: 480,
      committed: 5,
      spent: 4,
      remaining: 496,
    });
    expect(report.projectsRun.map((row) => [row.owner, row.fiscalYear])).toEqual([
      ['Runner', 2027],
    ]);
    expect(report.projectsRun[0]!.capex).toEqual({
      allocated: 100,
      committed: 15,
      spent: 10,
    });
    expect(report.projectsRun[0]!.opex).toEqual({
      allocated: 20,
      committed: 5,
      spent: 4,
    });
    // The cancelled owner's spelling does not become a row or canonical group.
    expect(report.totals.projectsRun.capex.allocated).toBe(100);
  });
});

describe('buildDivisionReport owner attribution', () => {
  it('attributes all project consumption to the program owner in Budget owned', () => {
    const report = buildDivisionReport(
      reportInput({
        programs: [
          program({
            id: 'p1',
            fiscalYear: 2027,
            owner: 'Program Owner',
            capexBudget: 1_000,
            opexBudget: 200,
          }),
          program({
            id: 'p2',
            fiscalYear: 2027,
            owner: 'Other Program Owner',
            capexBudget: 500,
          }),
        ],
        projects: [project('pr1', 'Project Runner'), project('pr2', 'Second Runner')],
        allocations: [
          allocation({
            id: 'a1',
            projectId: 'pr1',
            programId: 'p1',
            fiscalYear: 2027,
            allocationCapex: 300,
            allocationOpex: 100,
          }),
          allocation({
            id: 'a2',
            projectId: 'pr2',
            programId: 'p1',
            fiscalYear: 2027,
            allocationCapex: 200,
            allocationOpex: 50,
          }),
          allocation({
            id: 'a3',
            projectId: 'pr2',
            programId: 'p2',
            fiscalYear: 2027,
            allocationCapex: 100,
          }),
        ],
        execution: {
          byProgram: new Map([
            [
              'p1',
              execution({
                commitmentCapex: 400,
                openCommitmentCapex: 300,
                spendCapex: 150,
                currentSpendCapex: 100,
                commitmentOpex: 80,
                openCommitmentOpex: 40,
                spendOpex: 30,
                currentSpendOpex: 20,
              }),
            ],
            ['p2', execution({ commitmentCapex: 70, spendCapex: 25, currentSpendCapex: 25 })],
          ]),
          byAllocation: new Map([
            [
              'a1',
              execution({
                commitmentCapex: 250,
                spendCapex: 90,
                currentSpendCapex: 60,
                commitmentOpex: 60,
                spendOpex: 20,
                currentSpendOpex: 15,
              }),
            ],
            [
              'a2',
              execution({
                commitmentCapex: 150,
                spendCapex: 60,
                currentSpendCapex: 40,
                commitmentOpex: 20,
                spendOpex: 10,
                currentSpendOpex: 5,
              }),
            ],
            ['a3', execution({ commitmentCapex: 70, spendCapex: 25, currentSpendCapex: 25 })],
          ]),
          byRecurringItem: new Map(),
        },
      }),
    );

    const byOwner = new Map(report.budgetOwned.map((row) => [row.owner, row]));
    // Both projects' allocations and consumption land under the program owner.
    expect(byOwner.get('Program Owner')?.programs.capex).toEqual({
      effectiveBudget: 1_000,
      carryIn: 0,
      available: 1_000,
      allocated: 500,
      unallocated: 500,
      committed: 400,
      spent: 150,
      remaining: 600,
    });
    expect(byOwner.get('Program Owner')?.programs.opex).toEqual({
      effectiveBudget: 200,
      carryIn: 0,
      available: 200,
      allocated: 150,
      unallocated: 50,
      committed: 80,
      spent: 30,
      remaining: 140,
    });
    expect(byOwner.get('Other Program Owner')?.programs.capex.allocated).toBe(100);
    expect(byOwner.get('Other Program Owner')?.programs.capex.remaining).toBe(475);
    // The project owners are not program owners, so Budget owned never names them.
    expect(byOwner.has('Project Runner')).toBe(false);
    expect(byOwner.has('Second Runner')).toBe(false);

    const projectsByOwner = new Map(report.projectsRun.map((row) => [row.owner, row]));
    expect(projectsByOwner.get('Project Runner')?.capex).toEqual({
      allocated: 300,
      committed: 250,
      spent: 90,
    });
    expect(projectsByOwner.get('Project Runner')?.opex).toEqual({
      allocated: 100,
      committed: 60,
      spent: 20,
    });
    expect(projectsByOwner.get('Second Runner')?.capex).toEqual({
      allocated: 300,
      committed: 220,
      spent: 85,
    });
    expect(projectsByOwner.get('Second Runner')?.opex).toEqual({
      allocated: 50,
      committed: 20,
      spent: 10,
    });
  });
});

describe('buildDivisionReport correction markers', () => {
  const base = {
    programs: [
      program({ id: 'p1', fiscalYear: 2027, owner: 'Owner A', capexBudget: 100 }),
      program({ id: 'p2', fiscalYear: 2028, owner: 'Owner A', capexBudget: 200 }),
      program({ id: 'p3', fiscalYear: 2027, owner: 'Owner B', capexBudget: 300 }),
    ],
    projects: [project('pr1', 'Runner A'), project('pr2', 'Runner B')],
    allocations: [
      allocation({
        id: 'a1',
        projectId: 'pr1',
        programId: 'p1',
        fiscalYear: 2027,
        allocationCapex: 40,
      }),
      allocation({
        id: 'a2',
        projectId: 'pr1',
        programId: 'p2',
        fiscalYear: 2028,
        allocationCapex: 60,
      }),
      allocation({
        id: 'a3',
        projectId: 'pr2',
        programId: 'p3',
        fiscalYear: 2027,
        allocationCapex: 80,
      }),
    ],
    recurringOps: [
      recurring({ id: 'r1', fiscalYear: 2027, owner: 'Owner A', opexBudget: 10 }),
      recurring({ id: 'r2', fiscalYear: 2027, owner: 'Owner B', opexBudget: 20 }),
    ],
  };

  it('marks only the owner x fiscal-year rows resting on corrected records', () => {
    const report = buildDivisionReport(
      reportInput({
        ...base,
        allocationCommitments: [{ id: 'c1', allocationId: 'a2' }],
        correctedPrograms: new Set(['p1']),
        correctedRecurringItems: new Set(['r2']),
      }),
    );

    const flags = new Map(
      report.budgetOwned.map((row) => [`${row.owner}:${row.fiscalYear}`, row.corrected]),
    );
    expect(flags.get('Owner A:2027')).toBe(true);
    expect(flags.get('Owner A:2028')).toBe(false);
    expect(flags.get('Owner B:2027')).toBe(true);
    expect(report.projectsRun.every((row) => !row.corrected)).toBe(true);
  });

  it('marks projects-run rows by corrected project, allocation or commitment without marking other years', () => {
    const clean = buildDivisionReport(reportInput(base));

    const byAllocation = buildDivisionReport(
      reportInput({
        ...base,
        correctedRecords: new Set(['a1']),
      }),
    );
    expect(
      byAllocation.projectsRun.map((row) => [row.owner, row.fiscalYear, row.corrected]),
    ).toEqual([
      ['Runner A', 2027, true],
      ['Runner A', 2028, false],
      ['Runner B', 2027, false],
    ]);

    const byCommitment = buildDivisionReport(
      reportInput({
        ...base,
        allocationCommitments: [{ id: 'c2', allocationId: 'a2' }],
        correctedRecords: new Set(['c2']),
      }),
    );
    expect(
      byCommitment.projectsRun.map((row) => [row.owner, row.fiscalYear, row.corrected]),
    ).toEqual([
      ['Runner A', 2027, false],
      ['Runner A', 2028, true],
      ['Runner B', 2027, false],
    ]);

    // A corrected project record marks every fiscal year of that project.
    const byProject = buildDivisionReport(
      reportInput({
        ...base,
        correctedRecords: new Set(['pr1']),
      }),
    );
    expect(byProject.projectsRun.map((row) => [row.owner, row.fiscalYear, row.corrected])).toEqual([
      ['Runner A', 2027, true],
      ['Runner A', 2028, true],
      ['Runner B', 2027, false],
    ]);

    // A record that contributes to neither table (e.g. an ijin prinsip) marks nothing.
    const unrelated = buildDivisionReport(
      reportInput({
        ...base,
        correctedRecords: new Set(['not-in-the-division-tables']),
      }),
    );
    expect(unrelated.budgetOwned.every((row) => !row.corrected)).toBe(true);
    expect(unrelated.projectsRun.every((row) => !row.corrected)).toBe(true);

    // The marker never changes a figure or a total.
    expect(byAllocation.totals).toEqual(clean.totals);
    expect(byProject.totals).toEqual(clean.totals);
  });
});

describe('divisionExportTables', () => {
  function sampleReport(): DivisionReport {
    return buildDivisionReport(
      reportInput({
        programs: [
          program({
            id: 'p1',
            fiscalYear: 2027,
            owner: 'Owner A',
            capexBudget: 1_000,
            opexBudget: 200,
            carryInCapex: 50,
            carryInOpex: 25,
          }),
          program({
            id: 'p2',
            fiscalYear: 2028,
            owner: 'Owner B',
            capexBudget: 300,
          }),
        ],
        projects: [project('pr1', 'Runner A'), project('pr2', 'Runner B')],
        allocations: [
          allocation({
            id: 'a1',
            projectId: 'pr1',
            programId: 'p1',
            fiscalYear: 2027,
            allocationCapex: 400,
            allocationOpex: 100,
          }),
          allocation({
            id: 'a2',
            projectId: 'pr2',
            programId: 'p2',
            fiscalYear: 2028,
            allocationCapex: 150,
          }),
        ],
        recurringOps: [
          recurring({ id: 'r1', fiscalYear: 2027, owner: 'Owner A', opexBudget: 80, carryInOpex: 5 }),
        ],
        execution: {
          byProgram: new Map([
            [
              'p1',
              execution({
                commitmentCapex: 120,
                openCommitmentCapex: 100,
                spendCapex: 60,
                currentSpendCapex: 50,
                commitmentOpex: 40,
                openCommitmentOpex: 30,
                spendOpex: 20,
                currentSpendOpex: 15,
              }),
            ],
          ]),
          byAllocation: new Map([
            [
              'a1',
              execution({
                commitmentCapex: 120,
                openCommitmentCapex: 100,
                spendCapex: 60,
                currentSpendCapex: 50,
              }),
            ],
          ]),
          byRecurringItem: new Map(),
        },
        correctedPrograms: new Set(['p1']),
        correctedRecords: new Set(['a2']),
      }),
    );
  }

  it('exports both tables with totals tables and no remaining column on Projects run', () => {
    const tables = divisionExportTables(sampleReport());

    expect(tables.map((candidate) => candidate.name)).toEqual([
      'Budget owned',
      'Budget owned totals',
      'Projects run',
      'Projects run totals',
    ]);

    const [budget, budgetTotal, projects, projectsTotal] = tables;
    expect(budget!.columns.map((column) => column.header)).toEqual([
      'Owner',
      'Fiscal year',
      'Capex effective budget',
      'Capex carry-in',
      'Capex available',
      'Capex allocated to projects',
      'Capex unallocated',
      'Capex committed',
      'Capex spent',
      'Capex program remaining',
      'Opex effective budget',
      'Opex carry-in',
      'Opex available',
      'Opex allocated to projects',
      'Opex unallocated',
      'Opex committed',
      'Opex spent',
      'Opex program remaining',
      'Recurring opex budget',
      'Recurring opex carry-in',
      'Recurring opex committed',
      'Recurring opex spent',
      'Recurring opex remaining',
      'Corrected after close',
    ]);

    expect(projects!.columns.map((column) => column.header)).toEqual([
      'Owner',
      'Fiscal year',
      'Capex allocated',
      'Capex committed',
      'Capex spent',
      'Opex allocated',
      'Opex committed',
      'Opex spent',
      'Corrected after close',
    ]);
    expect(projects!.columns.some((column) => /remaining/i.test(column.header))).toBe(false);
    // No custom-field columns are attached to the division report.
    expect(
      [...budget!.columns, ...projects!.columns].some((column) =>
        column.key.startsWith('custom:'),
      ),
    ).toBe(false);

    expect(budget!.rows[0]).toMatchObject({
      owner: 'Owner A',
      fiscalYear: 2027,
      capexEffectiveBudget: 1_000,
      capexCarryIn: 50,
      capexAvailable: 1_050,
      capexAllocated: 400,
      capexUnallocated: 650,
      capexCommitted: 120,
      capexSpent: 60,
      capexRemaining: 900,
      opexEffectiveBudget: 200,
      opexCarryIn: 25,
      opexAvailable: 225,
      opexAllocated: 100,
      opexUnallocated: 125,
      opexCommitted: 40,
      opexSpent: 20,
      opexRemaining: 180,
      recurringOpexBudget: 80,
      recurringOpexCarryIn: 5,
      recurringOpexCommitted: 0,
      recurringOpexSpent: 0,
      recurringOpexRemaining: 85,
    });
    expect(projects!.rows[0]).toMatchObject({
      owner: 'Runner A',
      fiscalYear: 2027,
      capexAllocated: 400,
      capexCommitted: 120,
      capexSpent: 60,
      opexAllocated: 100,
      opexCommitted: 0,
      opexSpent: 0,
    });
    expect(budgetTotal!.rows[0]).toMatchObject({
      label: 'All owners',
      capexEffectiveBudget: 1_300,
      recurringOpexRemaining: 85,
    });
    expect(projectsTotal!.rows[0]).toMatchObject({
      label: 'All projects',
      capexAllocated: 550,
    });
  });

  it('adds the correction column only to a marked table and keeps totals unmarked and unchanged', () => {
    const data = sampleReport();
    const plain = divisionExportTables(
      buildDivisionReport(
        reportInput({
          programs: [
            program({ id: 'p1', fiscalYear: 2027, owner: 'Owner A', capexBudget: 1_000 }),
          ],
          projects: [project('pr1', 'Runner A')],
          allocations: [
            allocation({
              id: 'a1',
              projectId: 'pr1',
              programId: 'p1',
              fiscalYear: 2027,
              allocationCapex: 400,
            }),
          ],
        }),
      ),
    );
    expect(documentNote(plain)).not.toContain(REPORT_CORRECTION_NOTE);

    const tables = divisionExportTables(data);
    const [budget, budgetTotal, projects, projectsTotal] = tables;
    expect(budget!.columns.at(-1)).toEqual({
      key: 'corrected',
      header: 'Corrected after close',
    });
    expect(projects!.columns.at(-1)).toEqual({
      key: 'corrected',
      header: 'Corrected after close',
    });
    expect(budget!.rows.map((row) => row.corrected)).toEqual(['yes', '']);
    expect(projects!.rows.map((row) => row.corrected)).toEqual(['', 'yes']);

    // Totals tables never gain the marker column, and a marker never moves a total.
    expect(budgetTotal!.columns.some((column) => column.key === 'corrected')).toBe(false);
    expect(projectsTotal!.columns.some((column) => column.key === 'corrected')).toBe(false);
    expect(budgetTotal!.rows.every((row) => !('corrected' in row))).toBe(true);
    expect(projectsTotal!.rows.every((row) => !('corrected' in row))).toBe(true);
    expect(budgetTotal!.rows[0]).toMatchObject({
      capexEffectiveBudget: 1_300,
      capexAllocated: 550,
    });
    expect(documentNote(tables)).toContain(REPORT_CORRECTION_NOTE);
  });

  it('catalogues the division report title', () => {
    expect(REPORT_TITLES.division).toBe('Division budget and spend');
  });
});
