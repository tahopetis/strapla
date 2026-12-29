import { describe, expect, it } from 'vitest';
import type { CustomFieldDefinition } from '@/domain/custom-fields';
import type { ParsedRow } from '@/lib/plan-import/parse';
import type { PlanCustomField } from './plan-import-fields';
import {
  planPlanImport,
  type PlanAnnualImportContext,
  type PlanImportPlanOptions,
  type PlanImportPlanResult,
  type PlanStrategicImportContext,
} from './plan-import-plan';

/**
 * The pure planner of the recurring plan-data import (#110, #129). Every
 * referential rule is exercised against a hand-built context, because the
 * planner has no database: the scene query is the only place that resolves
 * codes, and these tests pin the rules a file must satisfy before the load may
 * write anything.
 *
 * The parent is never read from the file any more (#129). A load passes the
 * wizard's wiring map (physical line → parent id); a dry run leaves it out and
 * validates every rule that does not need a parent yet. An allocation derives
 * its parent from the project's originating program in both modes.
 */

const FY = 2028;

const ANNUAL_PLAN_ID = 'annual-2028';
const PREVIOUS_ANNUAL_PLAN_ID = 'annual-2027';
const STRATEGIC_PLAN_ID = 'plan-1';

const SI_ONE = 'si-1';
const SI_TWO = 'si-2';

function row(line: number, values: Record<string, string | number | null>): ParsedRow {
  return { line, values };
}

function buildContext(overrides: Partial<PlanAnnualImportContext> = {}): PlanAnnualImportContext {
  const programsByCode = new Map([
    [
      'PRG-2027-001',
      {
        id: 'prog-2027-1',
        code: 'PRG-2027-001',
        fiscalYear: 2027,
        siId: SI_ONE,
        annualPlanId: PREVIOUS_ANNUAL_PLAN_ID,
      },
    ],
    [
      'PRG-2027-002',
      {
        id: 'prog-2027-2',
        code: 'PRG-2027-002',
        fiscalYear: 2027,
        siId: SI_TWO,
        annualPlanId: PREVIOUS_ANNUAL_PLAN_ID,
      },
    ],
    [
      'PRG-2028-001',
      {
        id: 'prog-2028-1',
        code: 'PRG-2028-001',
        fiscalYear: FY,
        siId: SI_ONE,
        annualPlanId: ANNUAL_PLAN_ID,
      },
    ],
    [
      'PRG-2028-002',
      {
        id: 'prog-2028-2',
        code: 'PRG-2028-002',
        fiscalYear: FY,
        siId: SI_TWO,
        annualPlanId: ANNUAL_PLAN_ID,
      },
    ],
    [
      'PRG-2029-001',
      {
        id: 'prog-2029-1',
        code: 'PRG-2029-001',
        fiscalYear: 2029,
        siId: SI_ONE,
        annualPlanId: 'annual-2029',
      },
    ],
  ]);

  const projectsByCode = new Map([
    [
      'PRJ-OLD',
      {
        id: 'proj-old',
        code: 'PRJ-OLD',
        startFiscalYear: 2027,
        endFiscalYear: 2029,
        originatingProgramId: 'prog-2027-1',
        siId: SI_ONE,
      },
    ],
    [
      'PRJ-ALLOCATED',
      {
        id: 'proj-allocated',
        code: 'PRJ-ALLOCATED',
        startFiscalYear: 2027,
        endFiscalYear: 2030,
        originatingProgramId: 'prog-2027-1',
        siId: SI_ONE,
      },
    ],
    [
      'PRJ-PAST',
      {
        id: 'proj-past',
        code: 'PRJ-PAST',
        startFiscalYear: 2025,
        endFiscalYear: 2027,
        originatingProgramId: 'prog-2027-1',
        siId: SI_ONE,
      },
    ],
    [
      'PRJ-VOIDED-ALLOC',
      {
        id: 'proj-voided-alloc',
        code: 'PRJ-VOIDED-ALLOC',
        startFiscalYear: 2027,
        endFiscalYear: 2029,
        originatingProgramId: 'prog-2027-1',
        siId: SI_ONE,
      },
    ],
  ]);

  return {
    scope: 'annual-plan',
    annualPlanId: ANNUAL_PLAN_ID,
    fiscalYear: FY,
    planStartFiscalYear: 2026,
    planEndFiscalYear: 2030,
    initiativeIdByCode: new Map([
      ['SI-01', SI_ONE],
      ['SI-02', SI_TWO],
    ]),
    programsByCode,
    targetProgramCodes: new Set(['PRG-2028-001', 'PRG-2028-002']),
    // The unique indexes are not partial: a voided row still owns its code (and
    // the project's allocation key), but it is never a valid live reference.
    occupiedProgramCodes: new Set([
      'PRG-2028-001',
      'PRG-2028-002',
      'PRG-2028-VOID',
    ]),
    existingProjectCodes: new Set([
      'PRJ-OLD',
      'PRJ-ALLOCATED',
      'PRJ-PAST',
      'PRJ-VOIDED-ALLOC',
    ]),
    projectsByCode,
    occupiedAllocationProjectCodes: new Set(['PRJ-ALLOCATED', 'PRJ-VOIDED-ALLOC']),
    occupiedRecurringOpsCodes: new Set<string>(),
    spendCategoryIdByName: new Map<string, string>(),
    ...overrides,
  };
}

function strategicContext(
  overrides: Partial<PlanStrategicImportContext> = {},
): PlanStrategicImportContext {
  return {
    scope: 'strategic-plan',
    strategicPlanId: STRATEGIC_PLAN_ID,
    occupiedInitiativeCodes: new Set(['SI-OLD']),
    ...overrides,
  };
}

/** A load of every row, with the given parent ids by physical line. */
function loadOptions(wiring: Record<number, string> = {}, selectedLines?: number[]): PlanImportPlanOptions {
  return {
    load: {
      wiring: new Map(
        Object.entries(wiring).map(([line, id]) => [Number(line), id] as const),
      ),
      selectedLines: selectedLines ? new Set(selectedLines) : undefined,
    },
  };
}

/** The default program wiring: every row is wired to the first initiative. */
function programWiring(rows: readonly ParsedRow[], byLine: Record<number, string> = {}) {
  return {
    ...Object.fromEntries(rows.map((entry) => [entry.line, SI_ONE])),
    ...byLine,
  };
}

/** The default project wiring: every row is wired to the target year program. */
function projectWiring(rows: readonly ParsedRow[], byLine: Record<number, string> = {}) {
  return {
    ...Object.fromEntries(rows.map((entry) => [entry.line, 'prog-2028-1'])),
    ...byLine,
  };
}

function planned(result: PlanImportPlanResult) {
  if (!result.plan) throw new Error(`expected a plan, got errors: ${JSON.stringify(result.errors)}`);
  return result.plan;
}

function programs(result: PlanImportPlanResult) {
  const plan = planned(result);
  if (plan.dataSet !== 'annual-programs') throw new Error(`wrong data set ${plan.dataSet}`);
  return plan.programs;
}

function projects(result: PlanImportPlanResult) {
  const plan = planned(result);
  if (plan.dataSet !== 'projects') throw new Error(`wrong data set ${plan.dataSet}`);
  return plan;
}

function allocations(result: PlanImportPlanResult) {
  const plan = planned(result);
  if (plan.dataSet !== 'project-year-allocations') throw new Error(`wrong data set ${plan.dataSet}`);
  return plan.allocations;
}

function initiatives(result: PlanImportPlanResult) {
  const plan = planned(result);
  if (plan.dataSet !== 'strategic-initiatives') throw new Error(`wrong data set ${plan.dataSet}`);
  return plan.initiatives;
}

// ---------------------------------------------------------------- strategic initiatives

function initiativeValues(overrides: Record<string, string | number | null> = {}) {
  return {
    code: 'SI-10',
    name: 'Digital service platform',
    owner: 'Chief Information Officer',
    objective: 'Consolidate citizen-facing services on one platform.',
    envelopeCapex: 9_500_000_000,
    envelopeOpex: 3_000_000_000,
    notes: null,
    ...overrides,
  };
}

function initiativeRow(line = 2, overrides: Record<string, string | number | null> = {}) {
  return row(line, initiativeValues(overrides));
}

describe('planPlanImport: strategic initiatives', () => {
  it('plans an initiative in the draft strategic plan', () => {
    const result = planPlanImport(
      'strategic-initiatives',
      [initiativeRow()],
      strategicContext(),
      [],
      loadOptions(),
    );

    expect(result.errors).toEqual([]);
    expect(initiatives(result)[0]).toMatchObject({
      line: 2,
      values: {
        planId: STRATEGIC_PLAN_ID,
        code: 'SI-10',
        name: 'Digital service platform',
        owner: 'Chief Information Officer',
        objective: 'Consolidate citizen-facing services on one platform.',
        envelopeCapex: 9_500_000_000,
        envelopeOpex: 3_000_000_000,
        notes: null,
      },
      customFieldValues: {},
    });
  });

  it('plans the list during a dry run, without writing a load', () => {
    const result = planPlanImport(
      'strategic-initiatives',
      [initiativeRow()],
      strategicContext(),
    );

    expect(result.errors).toEqual([]);
    expect(result.plan).toBeUndefined();
    expect(result.rows).toEqual([
      {
        line: 2,
        code: 'SI-10',
        name: 'Digital service platform',
        intendedParent: null,
        derivedParent: null,
      },
    ]);
  });

  it('rejects a code that the plan already holds, voided included', () => {
    const duplicate = planPlanImport(
      'strategic-initiatives',
      [initiativeRow(2, { code: 'SI-OLD' })],
      strategicContext(),
      [],
      loadOptions(),
    );
    expect(duplicate.errors).toEqual([
      {
        line: 2,
        column: 'Code',
        message: 'Initiative code SI-OLD already exists in this plan.',
      },
    ]);

    const twice = planPlanImport(
      'strategic-initiatives',
      [initiativeRow(2), initiativeRow(5)],
      strategicContext(),
      [],
      loadOptions(),
    );
    expect(twice.errors).toEqual([
      {
        line: 5,
        column: 'Code',
        message: 'Initiative code SI-10 already exists in this plan.',
      },
    ]);
  });

  it('applies the initiative form rules to text and money', () => {
    const code = planPlanImport(
      'strategic-initiatives',
      [initiativeRow(2, { code: 'SI 10' })],
      strategicContext(),
      [],
      loadOptions(),
    );
    expect(code.errors[0]).toMatchObject({
      line: 2,
      column: 'Code',
      message: 'Code may only contain letters, digits and hyphens.',
    });

    const name = planPlanImport(
      'strategic-initiatives',
      [initiativeRow(2, { name: '' })],
      strategicContext(),
      [],
      loadOptions(),
    );
    expect(name.errors).toEqual([{ line: 2, column: 'Name', message: 'Name is required.' }]);

    const envelope = planPlanImport(
      'strategic-initiatives',
      [initiativeRow(2, { envelopeCapex: -1 })],
      strategicContext(),
      [],
      loadOptions(),
    );
    expect(envelope.errors).toEqual([
      {
        line: 2,
        column: 'Capex envelope',
        message: 'Capex envelope must be a whole, non-negative number.',
      },
    ]);
  });

  it('reports every bad row of the file', () => {
    const result = planPlanImport(
      'strategic-initiatives',
      [initiativeRow(2, { code: 'SI-OLD' }), initiativeRow(6, { name: '' }), initiativeRow(9)],
      strategicContext(),
      [],
      loadOptions(),
    );

    expect(result.plan).toBeUndefined();
    expect(result.errors.map((error) => [error.line, error.column])).toEqual([
      [2, 'Code'],
      [6, 'Name'],
    ]);
  });
});

// ---------------------------------------------------------------- annual programs

function programValues(overrides: Record<string, string | number | null> = {}) {
  return {
    code: 'PRG-2028-010',
    name: 'Platform modernisation',
    owner: 'Head of IT',
    intendedSiCode: 'SI-01',
    continuationProgramCode: null,
    capexBudget: 1_500_000_000,
    opexBudget: 400_000_000,
    notes: null,
    ...overrides,
  };
}

function programRow(line = 2, overrides: Record<string, string | number | null> = {}) {
  return row(line, programValues(overrides));
}

function loadPrograms(
  rows: readonly ParsedRow[],
  context: PlanAnnualImportContext = buildContext(),
  byLine: Record<number, string> = {},
  customFields: readonly PlanCustomField[] = [],
  selectedLines?: number[],
) {
  return planPlanImport(
    'annual-programs',
    rows,
    context,
    customFields,
    loadOptions(programWiring(rows, byLine), selectedLines),
  );
}

describe('planPlanImport: annual programs', () => {
  it('plans a program wired to its strategic initiative', () => {
    const result = loadPrograms([programRow()]);

    expect(result.errors).toEqual([]);
    const [entry] = programs(result);
    expect(entry).toMatchObject({
      line: 2,
      values: {
        annualPlanId: ANNUAL_PLAN_ID,
        siId: SI_ONE,
        code: 'PRG-2028-010',
        name: 'Platform modernisation',
        owner: 'Head of IT',
        capexBudget: 1_500_000_000,
        opexBudget: 400_000_000,
        prevProgramId: null,
        notes: null,
      },
      customFieldValues: {},
    });
  });

  it('wires each row from the wiring map, not from the hint in the file', () => {
    // The hint is free text and never decides the parent (#129): the same file
    // row is wired to SI_TWO by the wizard and the hint is ignored.
    const result = loadPrograms([programRow(2, { intendedSiCode: 'SI-01' })], buildContext(), {
      2: SI_TWO,
    });

    expect(result.errors).toEqual([]);
    expect(programs(result)[0]?.values.siId).toBe(SI_TWO);
  });

  it('refuses a load row with no wired parent', () => {
    const result = planPlanImport(
      'annual-programs',
      [programRow()],
      buildContext(),
      [],
      loadOptions({}),
    );

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Strategic initiative',
        message: 'Strategic initiative is required. Choose it in the wiring step.',
      },
    ]);
  });

  it('refuses a parent id that is not an initiative of the plan', () => {
    const result = loadPrograms([programRow()], buildContext(), { 2: 'si-missing' });

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Strategic initiative',
        message: 'The selected strategic initiative does not exist in this plan.',
      },
    ]);
  });

  it('validates a file without parents during a dry run', () => {
    const result = planPlanImport('annual-programs', [programRow()], buildContext());

    expect(result.errors).toEqual([]);
    expect(result.plan).toBeUndefined();
    expect(result.rows).toEqual([
      {
        line: 2,
        code: 'PRG-2028-010',
        name: 'Platform modernisation',
        intendedParent: 'SI-01',
        derivedParent: null,
      },
    ]);
  });

  it('skips an unticked row and writes only the ticked lines', () => {
    const rows = [programRow(2), programRow(5, { code: 'PRG-2028-011' })];
    const result = loadPrograms(rows, buildContext(), {}, [], [5]);

    expect(result.errors).toEqual([]);
    expect(programs(result).map((entry) => entry.values.code)).toEqual(['PRG-2028-011']);
  });

  it('still refuses a bad unticked row, so a changed file cannot slip through', () => {
    const rows = [programRow(2), programRow(5, { code: 'PRG-2028-011', name: '' })];
    const result = loadPrograms(rows, buildContext(), {}, [], [2]);

    expect(result.errors).toEqual([{ line: 5, column: 'Name', message: 'Name is required.' }]);
  });

  it('links a continuation program from an earlier year of the same initiative', () => {
    const result = loadPrograms([programRow(2, { continuationProgramCode: 'PRG-2027-001' })]);

    expect(result.errors).toEqual([]);
    expect(programs(result)[0]?.values.prevProgramId).toBe('prog-2027-1');
  });

  it('rejects a program code that does not match the code rule', () => {
    const result = loadPrograms([programRow(2, { code: 'PRG 2028 010' })]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Code',
        message: 'Program code may only contain letters, digits and hyphens.',
      },
    ]);
  });

  it('rejects a program code longer than 40 characters', () => {
    const result = loadPrograms([programRow(2, { code: 'A'.repeat(41) })]);

    expect(result.errors[0]?.column).toBe('Code');
    expect(result.errors[0]?.message).toContain('at most 40');
  });

  it('rejects a code that already exists in the target year', () => {
    const result = loadPrograms([programRow(2, { code: 'PRG-2028-001' })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Code',
        message: 'Program code PRG-2028-001 already exists in FY2028.',
      },
    ]);
  });

  it('rejects a code repeated earlier in the same file', () => {
    const result = loadPrograms([programRow(2), programRow(5)]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({
      line: 5,
      column: 'Code',
      message: 'Program code PRG-2028-010 already exists in FY2028.',
    });
  });

  it('plans fresh codes when the target year held only voided programs', () => {
    // The unique index is not partial: only the voided code is occupied, so a
    // fresh code still plans while the voided record stays out of every lookup.
    const result = loadPrograms([programRow()], buildContext({
      targetProgramCodes: new Set<string>(),
      occupiedProgramCodes: new Set(['PRG-2028-VOID']),
      programsByCode: new Map(),
    }));

    expect(result.errors).toEqual([]);
    expect(programs(result)[0]?.values.code).toBe('PRG-2028-010');
  });

  it('rejects a code that a voided program still owns in the target year', () => {
    const result = loadPrograms([programRow(2, { code: 'PRG-2028-VOID' })]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Code',
        message: 'Program code PRG-2028-VOID already exists in FY2028.',
      },
    ]);
  });

  it('rejects a blank name defensively', () => {
    const result = loadPrograms([programRow(2, { name: '' })]);

    expect(result.errors).toEqual([
      { line: 2, column: 'Name', message: 'Name is required.' },
    ]);
  });

  it('rejects a continuation program that does not exist', () => {
    const result = loadPrograms([programRow(2, { continuationProgramCode: 'PRG-2027-099' })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Continuation program code',
        message: 'Continuation program PRG-2027-099 does not exist in this plan.',
      },
    ]);
  });

  it('rejects a continuation program from a different strategic initiative', () => {
    const result = loadPrograms([programRow(2, { continuationProgramCode: 'PRG-2027-002' })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Continuation program code',
        message: 'Continuation program PRG-2027-002 belongs to a different strategic initiative.',
      },
    ]);
  });

  it('rejects a continuation program that is not from an earlier fiscal year', () => {
    const targetYear = loadPrograms([
      programRow(2, { continuationProgramCode: 'PRG-2028-001' }),
    ]);
    expect(targetYear.errors).toEqual([
      {
        line: 2,
        column: 'Continuation program code',
        message: 'Continuation program PRG-2028-001 must be from an earlier fiscal year.',
      },
    ]);

    const laterYear = loadPrograms([
      programRow(2, { continuationProgramCode: 'PRG-2029-001' }),
    ]);
    expect(laterYear.errors).toEqual([
      {
        line: 2,
        column: 'Continuation program code',
        message: 'Continuation program PRG-2029-001 must be from an earlier fiscal year.',
      },
    ]);
  });

  it('rejects a negative budget defensively', () => {
    const result = loadPrograms([programRow(2, { capexBudget: -1 })]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Capex budget',
        message: 'Capex budget must be a whole, non-negative number.',
      },
    ]);
  });

  it('rejects notes longer than the program form accepts', () => {
    const result = loadPrograms([programRow(2, { notes: 'x'.repeat(2001) })]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      { line: 2, column: 'Notes', message: 'Must be at most 2000 characters.' },
    ]);
  });

  it('stores the form-trimmed text value', () => {
    const result = loadPrograms([programRow(2, { name: '  Platform modernisation  ' })]);

    expect(result.errors).toEqual([]);
    expect(programs(result)[0]?.values.name).toBe('Platform modernisation');
  });

  it('stores the trimmed owner and rejects one longer than 160 characters', () => {
    const trimmed = loadPrograms([programRow(2, { owner: '  Head of IT  ' })]);
    expect(trimmed.errors).toEqual([]);
    expect(programs(trimmed)[0]?.values.owner).toBe('Head of IT');

    const blank = loadPrograms([programRow(2, { owner: '   ' })]);
    expect(blank.errors).toEqual([]);
    expect(programs(blank)[0]?.values.owner).toBeNull();

    const tooLong = loadPrograms([programRow(2, { owner: 'x'.repeat(161) })]);
    expect(tooLong.plan).toBeUndefined();
    expect(tooLong.errors).toEqual([
      { line: 2, column: 'Owner', message: 'Must be at most 160 characters.' },
    ]);
  });

  it('reports every bad row, with its physical line', () => {
    const result = loadPrograms([
      programRow(2, { capexBudget: -1 }),
      programRow(7, { name: '' }),
      programRow(9),
    ]);

    expect(result.plan).toBeUndefined();
    expect(result.errors.map((error) => [error.line, error.column])).toEqual([
      [2, 'Capex budget'],
      [7, 'Name'],
    ]);
  });
});

// ---------------------------------------------------------------- projects

const CUSTOM: PlanCustomField = {
  column: 'deliveryNote',
  label: 'Delivery note',
  definition: {
    id: 'field-1',
    entityType: 'project',
    name: 'Delivery note',
    key: 'deliveryNote',
    type: 'text',
    required: true,
    description: '',
    example: '',
    position: 0,
  } satisfies CustomFieldDefinition,
};

function projectValues(overrides: Record<string, string | number | null> = {}) {
  return {
    code: 'PRJ-2028-010',
    name: 'Core network replacement',
    externalReference: 'DIPA-2028-014',
    owner: 'Network Manager',
    description: 'Replace the distribution layer.',
    startFiscalYear: 2028,
    endFiscalYear: 2030,
    allocatedBudgetFullLife: 1_500_000_000,
    submittedPrice: 1_450_000_000,
    finalDealPrice: 1_420_000_000,
    intendedProgramCode: 'PRG-2028-001',
    ijinDocumentNumber: null,
    ijinDocumentDate: null,
    ijinApprovedAmount: null,
    ijinApprover: null,
    ijinDocumentUrl: null,
    ijinNotes: null,
    ...overrides,
  };
}

function projectRow(line = 2, overrides: Record<string, string | number | null> = {}) {
  return row(line, projectValues(overrides));
}

function loadProjects(
  rows: readonly ParsedRow[],
  context: PlanAnnualImportContext = buildContext(),
  byLine: Record<number, string> = {},
  customFields: readonly PlanCustomField[] = [],
) {
  return planPlanImport(
    'projects',
    rows,
    context,
    customFields,
    loadOptions(projectWiring(rows, byLine)),
  );
}

describe('planPlanImport: projects', () => {
  it('plans a project wired to its originating annual program', () => {
    const result = loadProjects([projectRow()]);

    expect(result.errors).toEqual([]);
    const plan = projects(result);
    expect(plan.ijins).toEqual([]);
    expect(plan.projects[0]).toMatchObject({
      line: 2,
      values: {
        originatingProgramId: 'prog-2028-1',
        code: 'PRJ-2028-010',
        name: 'Core network replacement',
        externalReference: 'DIPA-2028-014',
        owner: 'Network Manager',
        description: 'Replace the distribution layer.',
        startFiscalYear: 2028,
        endFiscalYear: 2030,
        allocatedBudgetFullLife: 1_500_000_000,
        submittedPrice: 1_450_000_000,
        finalDealPrice: 1_420_000_000,
      },
      customFieldValues: {},
    });
    // The import never sets an opening figure or the record status.
    expect(plan.projects[0]?.values).not.toHaveProperty('openingAllocated');
    expect(plan.projects[0]?.values).not.toHaveProperty('status');
  });

  it('refuses a load row with no wired originating program', () => {
    const result = planPlanImport(
      'projects',
      [projectRow()],
      buildContext(),
      [],
      loadOptions({}),
    );

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Originating annual program',
        message: 'Originating annual program is required. Choose it in the wiring step.',
      },
    ]);
  });

  it('refuses a wired program that is not in the target year', () => {
    const result = loadProjects([projectRow()], buildContext(), { 2: 'prog-2027-1' });

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Originating annual program',
        message: 'The selected annual program does not exist in FY2028.',
      },
    ]);
  });

  it('validates a project without a parent during a dry run', () => {
    const result = planPlanImport('projects', [projectRow()], buildContext());

    expect(result.errors).toEqual([]);
    expect(result.plan).toBeUndefined();
    expect(result.rows[0]).toEqual({
      line: 2,
      code: 'PRJ-2028-010',
      name: 'Core network replacement',
      intendedParent: 'PRG-2028-001',
      derivedParent: null,
    });
  });

  it('plans the ijin prinsip record when any ijin column is filled', () => {
    const result = loadProjects([
      projectRow(2, {
        ijinDocumentNumber: '002/IP/2028',
        ijinDocumentDate: '2028-01-15',
        ijinApprovedAmount: 1_420_000_000,
        ijinApprover: 'Board of Directors',
        ijinDocumentUrl: 'https://example.go.id/ijin-prinsip/002-IP-2028',
        ijinNotes: 'Approved before year end.',
      }),
    ]);

    expect(result.errors).toEqual([]);
    expect(projects(result).ijins).toEqual([
      {
        line: 2,
        projectCode: 'PRJ-2028-010',
        ijin: {
          documentNumber: '002/IP/2028',
          documentDate: '2028-01-15',
          approvedAmount: 1_420_000_000,
          approver: 'Board of Directors',
          documentUrl: 'https://example.go.id/ijin-prinsip/002-IP-2028',
          notes: 'Approved before year end.',
        },
      },
    ]);
  });

  it('plans an ijin record from a single filled ijin column', () => {
    const result = loadProjects([
      projectRow(2, { ijinApprover: 'Board of Directors', ijinApprovedAmount: 900 }),
    ]);

    expect(result.errors).toEqual([]);
    expect(projects(result).ijins[0]?.ijin).toMatchObject({
      approver: 'Board of Directors',
      approvedAmount: 900,
      documentNumber: null,
    });
  });

  it('requires the approved amount once any ijin column is filled', () => {
    const result = loadProjects([projectRow(2, { ijinDocumentNumber: '002/IP/2028' })]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Ijin prinsip approved amount',
        message:
          'Ijin prinsip approved amount is required when any ijin prinsip field is filled.',
      },
    ]);
  });

  it('rejects a project code that already exists anywhere in the deployment', () => {
    const result = loadProjects([projectRow(2, { code: 'PRJ-OLD' })]);

    expect(result.errors).toEqual([
      { line: 2, column: 'Code', message: 'Project code PRJ-OLD already exists.' },
    ]);
  });

  it('rejects a project code repeated earlier in the same file', () => {
    const result = loadProjects([projectRow(2), projectRow(4)]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      { line: 4, column: 'Code', message: 'Project code PRJ-2028-010 already exists.' },
    ]);
  });

  it('rejects a code that does not match the code rule', () => {
    const result = loadProjects([projectRow(2, { code: 'PRJ/2028/010' })]);

    expect(result.errors[0]).toMatchObject({ line: 2, column: 'Code' });
    expect(result.errors[0]?.message).toContain('letters, digits and hyphens');
  });

  it('rejects project years that are out of order', () => {
    const result = loadProjects([projectRow(2, { startFiscalYear: 2029, endFiscalYear: 2028 })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Start fiscal year',
        message: 'The project end fiscal year must not be before its start.',
      },
    ]);
  });

  it('rejects a project that spans more than ten fiscal years', () => {
    const result = loadProjects([projectRow(2, { startFiscalYear: 2026, endFiscalYear: 2036 })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Start fiscal year',
        message: 'A project can span at most 10 fiscal years.',
      },
    ]);
  });

  it('rejects project years outside the plan horizon', () => {
    const result = loadProjects([projectRow(2, { startFiscalYear: 2025, endFiscalYear: 2027 })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Start fiscal year',
        message: 'The project years must be inside the strategic plan horizon (2026–2030).',
      },
    ]);
  });

  it('rejects a fiscal year below the supported range', () => {
    const result = loadProjects([projectRow(2, { startFiscalYear: 1999 })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Start fiscal year',
        message: 'start fiscal year must be a whole year between 2000 and 2100',
      },
    ]);
  });

  it('requires the project life to contain the target fiscal year', () => {
    // The form requires the originating program's fiscal year to fall inside the
    // project's life; an import's origin is always the target year.
    const result = loadProjects([projectRow(2, { startFiscalYear: 2029, endFiscalYear: 2030 })]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Start fiscal year',
        message:
          'The project must be active in FY2028 because its originating program is in that year.',
      },
    ]);
  });

  it('rejects an owner longer than the project form accepts', () => {
    const result = loadProjects([projectRow(2, { owner: 'x'.repeat(161) })]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      { line: 2, column: 'Owner', message: 'Must be at most 160 characters.' },
    ]);
  });

  it('rejects an ijin document number longer than the project form accepts', () => {
    const result = loadProjects([
      projectRow(2, { ijinDocumentNumber: 'x'.repeat(121), ijinApprovedAmount: 900 }),
    ]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Ijin prinsip document number',
        message: 'Must be at most 120 characters.',
      },
    ]);
  });

  it('stores the form-trimmed owner and external reference', () => {
    const result = loadProjects([
      projectRow(2, { owner: '  Network Manager  ', externalReference: ' DIPA-1 ' }),
    ]);

    expect(result.errors).toEqual([]);
    expect(projects(result).projects[0]?.values).toMatchObject({
      owner: 'Network Manager',
      externalReference: 'DIPA-1',
    });
  });

  it('rejects a negative money column defensively', () => {
    const result = loadProjects([projectRow(2, { allocatedBudgetFullLife: -1 })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Full-life allocated budget',
        message: 'Full-life allocated budget must be a whole, non-negative number.',
      },
    ]);
  });

  it('fails a row whose required custom field is missing', () => {
    const result = loadProjects([projectRow(2, { deliveryNote: null })], buildContext(), {}, [
      CUSTOM,
    ]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      { line: 2, column: 'Delivery note', message: 'Delivery note is required.' },
    ]);
  });

  it('attaches custom-field values keyed by field id', () => {
    const result = loadProjects(
      [projectRow(2, { deliveryNote: 'Handed over in Q4' })],
      buildContext(),
      {},
      [CUSTOM],
    );

    expect(result.errors).toEqual([]);
    expect(projects(result).projects[0]?.customFieldValues).toEqual({
      'field-1': 'Handed over in Q4',
    });
  });

  it('reports every bad row of the file', () => {
    const result = loadProjects([
      projectRow(2, { code: 'PRJ-OLD' }),
      projectRow(6, { ijinDocumentNumber: '002/IP/2028' }),
      projectRow(8, { code: 'PRJ-2028-011' }),
    ]);

    expect(result.plan).toBeUndefined();
    expect(result.errors.map((error) => [error.line, error.column])).toEqual([
      [2, 'Code'],
      [6, 'Ijin prinsip approved amount'],
    ]);
  });
});

// ---------------------------------------------------------------- project year allocations

function allocationValues(overrides: Record<string, string | number | null> = {}) {
  return {
    projectCode: 'PRJ-OLD',
    allocationCapex: 300_000_000,
    allocationOpex: 120_000_000,
    notes: 'Initial FY2028 allocation.',
    ...overrides,
  };
}

function allocationRow(line = 2, overrides: Record<string, string | number | null> = {}) {
  return row(line, allocationValues(overrides));
}

function loadAllocations(
  rows: readonly ParsedRow[],
  context: PlanAnnualImportContext = buildContext(),
  customFields: readonly PlanCustomField[] = [],
) {
  return planPlanImport(
    'project-year-allocations',
    rows,
    context,
    customFields,
    loadOptions(),
  );
}

describe('planPlanImport: project year allocations', () => {
  it('derives the target year program from the project’s initiative', () => {
    const result = loadAllocations([allocationRow()]);

    expect(result.errors).toEqual([]);
    expect(allocations(result)[0]).toMatchObject({
      line: 2,
      values: {
        projectId: 'proj-old',
        annualPlanId: ANNUAL_PLAN_ID,
        annualProgramId: 'prog-2028-1',
        allocationCapex: 300_000_000,
        allocationOpex: 120_000_000,
        notes: 'Initial FY2028 allocation.',
      },
      customFieldValues: {},
    });
    // Carry-in comes from the ledger, never from the file.
    expect(allocations(result)[0]?.values).not.toHaveProperty('carryInCapex');
    expect(allocations(result)[0]?.values).not.toHaveProperty('carryInOpex');
  });

  it('shows the derived program during a dry run', () => {
    const result = planPlanImport('project-year-allocations', [allocationRow()], buildContext());

    expect(result.errors).toEqual([]);
    expect(result.plan).toBeUndefined();
    expect(result.rows[0]).toEqual({
      line: 2,
      code: 'PRJ-OLD',
      name: null,
      intendedParent: null,
      derivedParent: 'PRG-2028-001',
    });
  });

  it('names the project when its initiative has no target year program', () => {
    const result = loadAllocations([allocationRow()], buildContext({
      targetProgramCodes: new Set(['PRG-2028-002']),
      programsByCode: new Map([
        [
          'PRG-2027-001',
          {
            id: 'prog-2027-1',
            code: 'PRG-2027-001',
            fiscalYear: 2027,
            siId: SI_ONE,
            annualPlanId: PREVIOUS_ANNUAL_PLAN_ID,
          },
        ],
      ]),
    }));

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Annual program',
        message: 'Project PRJ-OLD has no FY2028 annual program for its strategic initiative.',
      },
    ]);
  });

  it("uses the project's own wiring when its initiative has several target-year programs", () => {
    const context = buildContext({
      programsByCode: new Map([
        [
          'PRG-2028-001',
          {
            id: 'prog-2028-1',
            code: 'PRG-2028-001',
            fiscalYear: FY,
            siId: SI_ONE,
            annualPlanId: ANNUAL_PLAN_ID,
          },
        ],
        [
          'PRG-2028-003',
          {
            id: 'prog-2028-3',
            code: 'PRG-2028-003',
            fiscalYear: FY,
            siId: SI_ONE,
            annualPlanId: ANNUAL_PLAN_ID,
          },
        ],
      ]),
      targetProgramCodes: new Set(['PRG-2028-001', 'PRG-2028-003']),
      projectsByCode: new Map([
        [
          'PRJ-NEW',
          {
            id: 'proj-new',
            code: 'PRJ-NEW',
            startFiscalYear: FY,
            endFiscalYear: FY,
            originatingProgramId: 'prog-2028-1',
            originatingProgramFiscalYear: FY,
            siId: SI_ONE,
          },
        ],
      ]),
      existingProjectCodes: new Set(['PRJ-NEW']),
    });

    const result = planPlanImport(
      'project-year-allocations',
      [row(2, { projectCode: 'PRJ-NEW', allocationCapex: 10, allocationOpex: 2 })],
      context,
      [],
      { load: { wiring: new Map(), selectedLines: new Set([2]) } },
    );

    expect(result.errors).toEqual([]);
    expect(result.plan?.dataSet).toBe('project-year-allocations');
    const plan = result.plan;
    if (plan?.dataSet !== 'project-year-allocations') return;
    expect(plan.allocations[0]?.values.annualProgramId).toBe('prog-2028-1');
  });

  it('names the project when its initiative matches more than one target year program', () => {
    const result = loadAllocations([allocationRow()], buildContext({
      programsByCode: new Map([
        [
          'PRG-2028-001',
          {
            id: 'prog-2028-1',
            code: 'PRG-2028-001',
            fiscalYear: FY,
            siId: SI_ONE,
            annualPlanId: ANNUAL_PLAN_ID,
          },
        ],
        [
          'PRG-2028-003',
          {
            id: 'prog-2028-3',
            code: 'PRG-2028-003',
            fiscalYear: FY,
            siId: SI_ONE,
            annualPlanId: ANNUAL_PLAN_ID,
          },
        ],
      ]),
      targetProgramCodes: new Set(['PRG-2028-001', 'PRG-2028-003']),
    }));

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Annual program',
        message:
          'Project PRJ-OLD matches more than one FY2028 annual program for its strategic initiative (PRG-2028-001, PRG-2028-003).',
      },
    ]);
  });

  it('rejects an unknown project', () => {
    const result = loadAllocations([allocationRow(2, { projectCode: 'PRJ-MISSING' })]);

    expect(result.errors).toEqual([
      { line: 2, column: 'Project code', message: 'Project PRJ-MISSING does not exist.' },
    ]);
  });

  it('rejects a project that is not active in the target year', () => {
    const result = loadAllocations([allocationRow(2, { projectCode: 'PRJ-PAST' })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Project code',
        message: 'Project PRJ-PAST is not active in FY2028 (FY2025–FY2027).',
      },
    ]);
  });

  it('rejects a project that already has a live allocation in the target year', () => {
    const result = loadAllocations([allocationRow(2, { projectCode: 'PRJ-ALLOCATED' })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Project code',
        message: 'Project PRJ-ALLOCATED already has an allocation in FY2028.',
      },
    ]);
  });

  it('rejects a project whose allocation in the target year is voided', () => {
    // The unique index is not partial: a voided allocation still owns the key,
    // so the import reports the collision by line instead of failing on insert.
    const result = planPlanImport(
      'project-year-allocations',
      [allocationRow(2, { projectCode: 'PRJ-VOIDED-ALLOC' })],
      buildContext(),
    );

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Project code',
        message: 'Project PRJ-VOIDED-ALLOC already has an allocation in FY2028.',
      },
    ]);
  });

  it('rejects a project allocated twice inside the same file', () => {
    const result = loadAllocations([allocationRow(2), allocationRow(5)]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 5,
        column: 'Project code',
        message: 'Project PRJ-OLD already has an allocation in FY2028.',
      },
    ]);
  });

  it('rejects a negative allocation amount defensively', () => {
    const result = loadAllocations([allocationRow(2, { allocationOpex: -5 })]);

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Opex allocation',
        message: 'Opex allocation must be a whole, non-negative number.',
      },
    ]);
  });

  it('rejects notes longer than the allocation form accepts', () => {
    const result = loadAllocations([allocationRow(2, { notes: 'x'.repeat(2001) })]);

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      { line: 2, column: 'Notes', message: 'Must be at most 2000 characters.' },
    ]);
  });

  it('fails a row whose required custom field is missing', () => {
    const custom: PlanCustomField = {
      ...CUSTOM,
      definition: { ...CUSTOM.definition, entityType: 'project_year_allocation' },
    };
    const result = loadAllocations([allocationRow(2, { deliveryNote: '' })], buildContext(), [
      custom,
    ]);

    expect(result.errors).toEqual([
      { line: 2, column: 'Delivery note', message: 'Delivery note is required.' },
    ]);
  });

  it('reports every bad row of the file', () => {
    const result = planPlanImport('project-year-allocations', [
      allocationRow(2, { projectCode: 'PRJ-MISSING' }),
      allocationRow(4, { allocationOpex: -1 }),
      allocationRow(7),
    ], buildContext());

    expect(result.plan).toBeUndefined();
    expect(result.errors.map((error) => [error.line, error.column])).toEqual([
      [2, 'Project code'],
      [4, 'Opex allocation'],
    ]);
  });
});


// ---------------------------------------------------------------- recurring ops

function recurringOpsValues(overrides: Record<string, string | number | null> = {}) {
  return {
    code: 'RO-2028-001',
    name: 'Leased lines 2028',
    category: 'Connectivity',
    owner: 'Head of IT',
    opexBudget: 200_000_000,
    carryInOpex: null,
    notes: null,
    ...overrides,
  };
}

function recurringOpsRow(line = 2, overrides: Record<string, string | number | null> = {}) {
  return row(line, recurringOpsValues(overrides));
}

function recurringContext(overrides: Partial<PlanAnnualImportContext> = {}): PlanAnnualImportContext {
  return buildContext({
    occupiedRecurringOpsCodes: new Set(['RO-2028-000']),
    spendCategoryIdByName: new Map([
      ['Connectivity', 'cat-connectivity'],
      ['Cloud & Hosting', 'cat-cloud'],
    ]),
    ...overrides,
  });
}

function recurringOps(result: PlanImportPlanResult) {
  const plan = planned(result);
  if (plan.dataSet !== 'recurring-ops') throw new Error(`wrong data set ${plan.dataSet}`);
  return plan.recurringOps;
}

describe('planPlanImport: recurring ops', () => {
  it('plans a recurring ops item with its category and default carry-in', () => {
    const result = planPlanImport(
      'recurring-ops',
      [recurringOpsRow()],
      recurringContext(),
      [],
      loadOptions(),
    );

    expect(result.errors).toEqual([]);
    expect(result.rows).toEqual([
      { line: 2, code: 'RO-2028-001', name: 'Leased lines 2028', intendedParent: null, derivedParent: null },
    ]);
    expect(recurringOps(result)).toEqual([
      {
        line: 2,
        values: {
          annualPlanId: 'annual-2028',
          code: 'RO-2028-001',
          name: 'Leased lines 2028',
          categoryId: 'cat-connectivity',
          owner: 'Head of IT',
          opexBudget: 200_000_000,
          carryInOpex: 0,
          notes: null,
        },
        customFieldValues: {},
      },
    ]);
  });

  it('plans an explicit carry-in and no category', () => {
    const result = planPlanImport(
      'recurring-ops',
      [recurringOpsRow(2, { category: null, carryInOpex: 40_000_000 })],
      recurringContext(),
      [],
      loadOptions(),
    );

    expect(result.errors).toEqual([]);
    expect(recurringOps(result)[0]?.values).toMatchObject({
      categoryId: null,
      carryInOpex: 40_000_000,
    });
  });

  it('is a dry run without a load option: rows are reported and nothing is planned', () => {
    const result = planPlanImport('recurring-ops', [recurringOpsRow()], recurringContext());

    expect(result.errors).toEqual([]);
    expect(result.plan).toBeUndefined();
    expect(result.rows).toHaveLength(1);
  });

  it('rejects a code already taken in the target year, including voided items', () => {
    const result = planPlanImport(
      'recurring-ops',
      [recurringOpsRow(2, { code: 'RO-2028-000' })],
      recurringContext(),
      [],
      loadOptions(),
    );

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      { line: 2, column: 'Code', message: 'Recurring ops code RO-2028-000 already exists in FY2028.' },
    ]);
  });

  it('rejects a duplicate code inside the same file', () => {
    const result = planPlanImport(
      'recurring-ops',
      [
        recurringOpsRow(2, { code: 'RO-2028-001' }),
        recurringOpsRow(3, { code: 'RO-2028-001' }),
      ],
      recurringContext(),
      [],
      loadOptions(),
    );

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      { line: 3, column: 'Code', message: 'Recurring ops code RO-2028-001 already exists in FY2028.' },
    ]);
  });

  it('rejects an unknown or deactivated category by row', () => {
    const result = planPlanImport(
      'recurring-ops',
      [
        recurringOpsRow(2, { code: 'RO-2028-001', category: 'Connectivity' }),
        recurringOpsRow(3, { code: 'RO-2028-002', category: 'Retired category' }),
      ],
      recurringContext(),
      [],
      loadOptions(),
    );

    expect(result.plan).toBeUndefined();
    expect(result.errors).toEqual([
      {
        line: 3,
        column: 'Category',
        message: 'Spend category "Retired category" does not exist or is deactivated.',
      },
    ]);
  });

  it('applies the recurring ops form code rules', () => {
    const result = planPlanImport(
      'recurring-ops',
      [
        recurringOpsRow(2, { code: 'RO 2028' }),
        recurringOpsRow(3, { code: '' }),
      ],
      recurringContext(),
    );

    expect(result.errors).toEqual([
      {
        line: 2,
        column: 'Code',
        message: 'Recurring ops code may only contain letters, digits and hyphens.',
      },
      { line: 3, column: 'Code', message: 'Code is required.' },
    ]);
  });
});
