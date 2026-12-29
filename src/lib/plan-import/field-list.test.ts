import { describe, expect, it } from 'vitest';
import {
  PLAN_IMPORT_DATA_SETS,
  PLAN_IMPORT_DATA_SET_ORDER,
  PLAN_IMPORT_PARENT_LABELS,
  PLAN_OWNER_COLUMNS,
  PlanFieldListError,
  isPlanAnnualImportDataSetId,
  isPlanImportDataSetId,
  planImportFieldList,
  planImportLoadReason,
  planImportReasonConvention,
  planImportScopeFor,
  type PlanImportDataSetId,
} from './field-list';
import type { ImportField } from '../import/types';

const ownerColumn: ImportField = {
  name: 'procurementMethod',
  label: 'Procurement method',
  type: 'text',
  required: false,
  description: 'Owner-added column: how the project is procured.',
  example: 'Tender',
};

describe('plan data sets', () => {
  it('declares one data set per entity and its scope', () => {
    expect(Object.keys(PLAN_IMPORT_DATA_SETS)).toEqual([
      'strategic-initiatives',
      'annual-programs',
      'projects',
      'project-year-allocations',
      'recurring-ops',
    ]);
    expect(PLAN_IMPORT_DATA_SETS['strategic-initiatives'].title).toBe('Strategic initiatives');
    expect(PLAN_IMPORT_DATA_SETS['annual-programs'].title).toBe('Annual programs');
    expect(PLAN_IMPORT_DATA_SETS.projects.title).toBe('Projects');
    expect(PLAN_IMPORT_DATA_SETS['project-year-allocations'].title).toBe(
      'Project year allocations',
    );
    expect(PLAN_IMPORT_DATA_SETS['recurring-ops'].title).toBe('Recurring ops');

    expect(PLAN_IMPORT_DATA_SETS['strategic-initiatives'].scope).toBe('strategic-plan');
    expect(PLAN_IMPORT_DATA_SETS['annual-programs'].scope).toBe('annual-plan');
    expect(PLAN_IMPORT_DATA_SETS.projects.scope).toBe('annual-plan');
    expect(PLAN_IMPORT_DATA_SETS['project-year-allocations'].scope).toBe('annual-plan');
    expect(PLAN_IMPORT_DATA_SETS['recurring-ops'].scope).toBe('annual-plan');
    expect(planImportScopeFor('strategic-initiatives')).toBe('strategic-plan');
    expect(planImportScopeFor('projects')).toBe('annual-plan');
  });

  it('declares how each row reaches its parent in the wizard', () => {
    // The templates carry the list only: the parent of every created row is
    // chosen in the wizard's third step, never read from a parent-code column.
    expect(PLAN_IMPORT_DATA_SETS['strategic-initiatives'].parent).toBe('none');
    expect(PLAN_IMPORT_DATA_SETS['annual-programs'].parent).toBe('strategic-initiative');
    expect(PLAN_IMPORT_DATA_SETS.projects.parent).toBe('annual-program');
    expect(PLAN_IMPORT_DATA_SETS['project-year-allocations'].parent).toBe(
      'derived-annual-program',
    );
    expect(PLAN_IMPORT_DATA_SETS['recurring-ops'].parent).toBe('none');
  });

  it('keeps the annual plan sets in dependency order', () => {
    expect(PLAN_IMPORT_DATA_SET_ORDER).toEqual([
      'annual-programs',
      'projects',
      'project-year-allocations',
      'recurring-ops',
    ]);
    expect(isPlanImportDataSetId('strategic-initiatives')).toBe(true);
    expect(isPlanImportDataSetId('projects')).toBe(true);
    expect(isPlanImportDataSetId('allocations')).toBe(false);
    expect(isPlanAnnualImportDataSetId('strategic-initiatives')).toBe(false);
    expect(isPlanAnnualImportDataSetId('annual-programs')).toBe(true);
    expect(isPlanAnnualImportDataSetId('recurring-ops')).toBe(true);
  });

  it('labels each parent choice for the wiring table', () => {
    expect(PLAN_IMPORT_PARENT_LABELS['strategic-initiative']).toBe('Strategic initiative');
    expect(PLAN_IMPORT_PARENT_LABELS['annual-program']).toBe('Originating annual program');
    expect(PLAN_IMPORT_PARENT_LABELS['derived-annual-program']).toBe('Annual program');
    expect(PLAN_IMPORT_PARENT_LABELS.none).toBe('');
    for (const dataSet of dataSetIds()) {
      const kind = PLAN_IMPORT_DATA_SETS[dataSet].parent;
      if (kind !== 'none') expect(PLAN_IMPORT_PARENT_LABELS[kind].trim()).not.toBe('');
    }
  });

  it('declares the app-owned columns of each data set, in order', () => {
    expect(names('strategic-initiatives')).toEqual([
      'code',
      'name',
      'owner',
      'objective',
      'envelopeCapex',
      'envelopeOpex',
      'notes',
    ]);
    expect(names('annual-programs')).toEqual([
      'code',
      'name',
      'owner',
      'intendedSiCode',
      'continuationProgramCode',
      'capexBudget',
      'opexBudget',
      'notes',
    ]);
    expect(names('projects')).toEqual([
      'code',
      'name',
      'externalReference',
      'owner',
      'description',
      'startFiscalYear',
      'endFiscalYear',
      'allocatedBudgetFullLife',
      'submittedPrice',
      'finalDealPrice',
      'intendedProgramCode',
      'ijinDocumentNumber',
      'ijinDocumentDate',
      'ijinApprovedAmount',
      'ijinApprover',
      'ijinDocumentUrl',
      'ijinNotes',
    ]);
    expect(names('project-year-allocations')).toEqual([
      'projectCode',
      'allocationCapex',
      'allocationOpex',
      'notes',
    ]);
    expect(names('recurring-ops')).toEqual([
      'code',
      'name',
      'category',
      'owner',
      'opexBudget',
      'carryInOpex',
      'notes',
    ]);
  });

  it('requires the identifying, year and budget columns and leaves metadata optional', () => {
    expect(required(fields('strategic-initiatives'))).toEqual([
      'code',
      'name',
      'envelopeCapex',
      'envelopeOpex',
    ]);
    expect(required(fields('annual-programs'))).toEqual([
      'code',
      'name',
      'capexBudget',
      'opexBudget',
    ]);
    const programOwner = fields('annual-programs').find((field) => field.name === 'owner');
    expect(programOwner).toMatchObject({
      label: 'Owner',
      type: 'text',
      required: false,
    });
    expect(required(fields('projects'))).toEqual([
      'code',
      'name',
      'startFiscalYear',
      'endFiscalYear',
      'allocatedBudgetFullLife',
    ]);
    expect(required(fields('project-year-allocations'))).toEqual([
      'projectCode',
      'allocationCapex',
      'allocationOpex',
    ]);
    expect(required(fields('recurring-ops'))).toEqual(['code', 'name', 'opexBudget']);
  });

  it('drops the parent-code columns and carries only a free-text hint', () => {
    // #129: a program's SI and a project's originating program are wired in the
    // wizard's third step, so the file never states them as required data. The
    // hint column only pre-selects the dropdown and is never validated.
    expect(names('annual-programs')).not.toContain('siCode');
    expect(names('projects')).not.toContain('programCode');
    expect(names('project-year-allocations')).not.toContain('programCode');

    const programHint = fields('annual-programs').find(
      (field) => field.name === 'intendedSiCode',
    );
    expect(programHint).toMatchObject({
      label: 'Intended strategic initiative code',
      type: 'text',
      required: false,
    });
    const projectHint = fields('projects').find(
      (field) => field.name === 'intendedProgramCode',
    );
    expect(projectHint).toMatchObject({
      label: 'Intended program code',
      type: 'text',
      required: false,
    });
  });

  it('keeps opening-balance figures and carry-in out of the columns', () => {
    // The recurring import creates new records; opening figures and carry-in
    // belong to the opening load and the carry-over ledger (ADR-0003).
    for (const id of dataSetIds()) {
      const declared = names(id);
      expect(declared).not.toContain('openingAllocated');
      expect(declared).not.toContain('openingCommitted');
      expect(declared).not.toContain('openingSpent');
      expect(declared).not.toContain('carryInCapex');
      if (id !== 'recurring-ops') expect(declared).not.toContain('carryInOpex');
      expect(declared).not.toContain('priorCapex');
      expect(declared).not.toContain('priorOpex');
    }
    // A recurring ops item's carry-in is an in-place input outside the ledger
    // (ADR-0006 §7), so it is a typed column on the recurring data set.
    expect(names('recurring-ops')).toContain('carryInOpex');
  });

  it('validates fiscal years with the integer rule, never the money rule', () => {
    for (const name of ['startFiscalYear', 'endFiscalYear']) {
      const field = fields('projects').find((candidate) => candidate.name === name);
      expect(field).toMatchObject({ type: 'number', numberRule: 'integer' });
    }
    // Money columns keep the Rupiah rule (no explicit override).
    const capex = fields('annual-programs').find((field) => field.name === 'capexBudget');
    expect(capex?.numberRule).toBeUndefined();
    const envelope = fields('strategic-initiatives').find(
      (field) => field.name === 'envelopeCapex',
    );
    expect(envelope?.numberRule).toBeUndefined();
  });

  it('declares a date column so every declared type is exercised', () => {
    expect(types('projects')).toContain('date');
    expect(types('annual-programs')).toContain('text');
    expect(types('project-year-allocations')).toContain('number');
    expect(types('strategic-initiatives')).toContain('number');
  });

  it('gives every field a unique name and label, type, description and example', () => {
    for (const id of dataSetIds()) {
      const declared = fields(id);
      expect(new Set(declared.map((field) => field.name)).size).toBe(declared.length);
      expect(new Set(declared.map((field) => field.label.toLowerCase())).size).toBe(
        declared.length,
      );
      for (const field of declared) {
        expect(['text', 'number', 'date']).toContain(field.type);
        expect(field.required).toBeTypeOf('boolean');
        expect(field.description.trim()).not.toBe('');
        expect(field.example).not.toBe('');
        expect(typeof field.owner).toBe('boolean');
      }
      expect(declared.filter((field) => field.owner)).toHaveLength(
        PLAN_OWNER_COLUMNS[id].length,
      );
      expect(PLAN_IMPORT_DATA_SETS[id].description.trim()).not.toBe('');
    }
  });
});

describe('owner-added columns', () => {
  it('commits one owner column on projects as the acceptance demonstration', () => {
    const declared = planImportFieldList('projects');
    expect(declared.find((field) => field.name === 'procurementMethod')?.owner).toBe(true);
    expect(PLAN_OWNER_COLUMNS['strategic-initiatives']).toEqual([]);
    expect(PLAN_OWNER_COLUMNS['annual-programs']).toEqual([]);
    expect(PLAN_OWNER_COLUMNS['project-year-allocations']).toEqual([]);
    expect(PLAN_OWNER_COLUMNS['recurring-ops']).toEqual([]);
  });

  it('merges a typed owner column into the declared field list', () => {
    const declared = planImportFieldList('projects', [ownerColumn]);
    const merged = declared.find((field) => field.name === 'procurementMethod');
    expect(merged).toMatchObject({
      label: 'Procurement method',
      type: 'text',
      required: false,
      owner: true,
    });
    expect(declared).toHaveLength(planImportFieldList('projects', []).length + 1);
  });

  it('validates owner columns like app-owned columns', () => {
    expect(() =>
      planImportFieldList('projects', [{ ...ownerColumn, type: 'boolean' as never }]),
    ).toThrow(PlanFieldListError);
    expect(() => planImportFieldList('projects', [{ ...ownerColumn, name: '' }])).toThrow(
      PlanFieldListError,
    );
    expect(() => planImportFieldList('projects', [{ ...ownerColumn, example: '' }])).toThrow(
      PlanFieldListError,
    );
  });

  it('rejects an owner column that collides with an app-owned column', () => {
    expect(() =>
      planImportFieldList('projects', [{ ...ownerColumn, name: 'finalDealPrice' }]),
    ).toThrow(/finalDealPrice/);
    expect(() => planImportFieldList('projects', [{ ...ownerColumn, label: 'Name' }])).toThrow(
      /Name/,
    );
  });
});

describe('planImportReasonConvention', () => {
  it('renders the documented reason convention for the target fiscal year', () => {
    expect(planImportReasonConvention(2028)).toBe(
      'Plan data — FY2028 import / <reference>',
    );
    expect(planImportReasonConvention(2030)).toBe(
      'Plan data — FY2030 import / <reference>',
    );
  });

  it('rejects an implausible fiscal year', () => {
    expect(() => planImportReasonConvention(0)).toThrow(PlanFieldListError);
    expect(() => planImportReasonConvention(1999)).toThrow(PlanFieldListError);
    expect(() => planImportReasonConvention(2101)).toThrow(PlanFieldListError);
    expect(() => planImportReasonConvention(2028.5)).toThrow(PlanFieldListError);
  });

  it('fills the trimmed reference into the stored load reason', () => {
    expect(planImportLoadReason(2028, '  DRAFT-2028-07  ')).toBe(
      'Plan data — FY2028 import / DRAFT-2028-07',
    );
    expect(() => planImportLoadReason(1800, 'x')).toThrow(PlanFieldListError);
  });
});

function dataSetIds(): PlanImportDataSetId[] {
  return Object.keys(PLAN_IMPORT_DATA_SETS) as PlanImportDataSetId[];
}

function fields(id: PlanImportDataSetId) {
  return planImportFieldList(id);
}

function names(id: PlanImportDataSetId): string[] {
  // App-owned only: the default list merges the committed owner columns in.
  return planImportFieldList(id, []).map((field) => field.name);
}

function required(declared: ReturnType<typeof planImportFieldList>): string[] {
  return declared.filter((field) => field.required).map((field) => field.name);
}

function types(id: PlanImportDataSetId): string[] {
  return planImportFieldList(id).map((field) => field.type);
}
