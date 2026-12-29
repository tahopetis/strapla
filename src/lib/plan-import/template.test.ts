import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  PLAN_IMPORT_DATA_SETS,
  planImportFieldList,
  type PlanImportDataSetId,
} from './field-list';
import type { ImportField } from '../import/types';
import {
  buildPlanCsvTemplate,
  buildPlanXlsxTemplate,
  planTemplateFileName,
} from './template';

const DATA_SET_ORDER_INSTRUCTION =
  'Data sets are imported in dependency order: annual programs, then projects, then project year allocations. Recurring ops items are independent of those parents. Import before closing the previous fiscal year. The parent of every row (strategic initiative, originating program, or the allocation’s derived program) is wired in the wizard’s third step; recurring ops items have no parent.';

const STRATEGIC_DATA_SET_INSTRUCTION =
  'The strategic plan must be a draft. This data set is the initiative list only: every annual program created later is wired to its initiative in the wizard’s third step.';

const ownerColumn: ImportField = {
  name: 'procurementMethod',
  label: 'Procurement method',
  type: 'text',
  required: false,
  description: 'Owner-added column: how the project is procured.',
  example: 'Tender',
};

function headerRow(csv: string): string {
  const line = csv
    .split(/\r?\n/)
    .find((candidate) => candidate.trim() !== '' && !candidate.startsWith('#'));
  if (!line) throw new Error('template has no header row');
  return line;
}

function dataSetIds(): PlanImportDataSetId[] {
  return Object.keys(PLAN_IMPORT_DATA_SETS) as PlanImportDataSetId[];
}

describe('buildPlanCsvTemplate', () => {
  const csv = buildPlanCsvTemplate({ dataSet: 'annual-programs', fiscalYear: 2028 });

  it('starts with the documented reason convention and the product label', () => {
    expect(csv).toContain('Plan data — FY2028 import / <reference>');
    expect(csv).toContain('Strapla plan-data import — Annual programs');
    expect(csv).not.toContain('Opening balance');
  });

  it('states the data-set order and the year-close cycle', () => {
    expect(csv).toContain(DATA_SET_ORDER_INSTRUCTION);
  });

  it('gives the strategic initiative list its own instruction, not the annual cycle', () => {
    const template = buildPlanCsvTemplate({
      dataSet: 'strategic-initiatives',
      fiscalYear: 2026,
    });
    expect(template).toContain(STRATEGIC_DATA_SET_INSTRUCTION);
    expect(template).not.toContain(DATA_SET_ORDER_INSTRUCTION);
    expect(template).toContain('Strapla plan-data import — Strategic initiatives');
    expect(template).toContain('each annual program is wired to its initiative');
  });

  it('states that the parent is wired in the wizard, not a template column', () => {
    expect(csv).toContain('wired in the wizard’s third step');
    const projects = buildPlanCsvTemplate({ dataSet: 'projects', fiscalYear: 2028 });
    expect(projects).toContain('wired to its originating annual program');
  });

  it('declares every column in the field-list order', () => {
    for (const dataSet of dataSetIds()) {
      const template = buildPlanCsvTemplate({ dataSet, fiscalYear: 2028 });
      const labels = planImportFieldList(dataSet).map((field) => field.label);
      expect(headerRow(template), dataSet).toBe(labels.join(','));
    }
  });

  it('documents each column with its type, required flag and description', () => {
    const fields = planImportFieldList('projects');
    const projects = buildPlanCsvTemplate({ dataSet: 'projects', fiscalYear: 2028 });
    for (const field of fields) {
      expect(projects).toContain(`#   ${field.label} — ${field.description}`);
      expect(projects).toContain(`(${field.type}, ${field.required ? 'required' : 'optional'})`);
    }
  });

  it('includes a commented example row built from the declared examples', () => {
    expect(csv).toContain(
      '# PRG-2028-001,Platform modernisation,Head of IT,SI-01,PRG-2027-001,1500000000,400000000,Imported with the plan draft.',
    );
  });

  it('appends an owner-added typed column', () => {
    const withOwner = buildPlanCsvTemplate({
      dataSet: 'annual-programs',
      fiscalYear: 2028,
      ownerColumns: [ownerColumn],
    });
    const header = headerRow(withOwner);
    expect(header.endsWith(',Procurement method')).toBe(true);
    expect(withOwner).toContain('Tender');
    expect(withOwner).toContain('Owner-added column: how the project is procured.');
  });

  it('renders the registry example date against the target fiscal year', () => {
    const reviewDate: ImportField = {
      name: 'reviewDate',
      label: 'Review date',
      type: 'date',
      required: false,
      description: 'Owner-added column: date of the procurement review.',
      example: '2029-01-01',
    };
    const template = buildPlanCsvTemplate({
      dataSet: 'annual-programs',
      fiscalYear: 2029,
      ownerColumns: [reviewDate],
    });
    expect(headerRow(template).endsWith(',Review date')).toBe(true);
    expect(template).toContain('2029-01-01');
  });
});

describe('buildPlanXlsxTemplate', () => {
  it('writes an Instructions sheet and a Data sheet with the declared headers', async () => {
    const bytes = await buildPlanXlsxTemplate({
      dataSet: 'annual-programs',
      fiscalYear: 2028,
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as ExcelJS.Buffer);

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['Instructions', 'Data']);

    const data = workbook.getWorksheet('Data');
    const labels = planImportFieldList('annual-programs').map((field) => field.label);
    expect(data?.getRow(1).values).toEqual([undefined, ...labels]);

    const instructions = workbook.getWorksheet('Instructions');
    const text = cellTexts(instructions).join('\n');
    expect(text).toContain('Plan data — FY2028 import / <reference>');
    expect(text).toContain('Strapla plan-data import');
    expect(text).toContain('Annual programs');
    expect(text).toContain(DATA_SET_ORDER_INSTRUCTION);
    for (const field of planImportFieldList('annual-programs')) {
      expect(text).toContain(field.label);
      expect(text).toContain(field.description);
      expect(text).toContain(field.example);
    }
  });

  it('appends an owner-added typed column to the Data sheet and the instructions table', async () => {
    const bytes = await buildPlanXlsxTemplate({
      dataSet: 'project-year-allocations',
      fiscalYear: 2028,
      ownerColumns: [ownerColumn],
    });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as ExcelJS.Buffer);

    const data = workbook.getWorksheet('Data');
    expect(data?.getRow(1).values).toContain('Procurement method');
    const text = cellTexts(workbook.getWorksheet('Instructions')).join('\n');
    expect(text).toContain('Owner-added column: how the project is procured.');
  });
});

describe('planTemplateFileName', () => {
  it('names the file after the data set and the format', () => {
    expect(planTemplateFileName('annual-programs', 'csv')).toBe(
      'strapla-plan-annual-programs-template.csv',
    );
    expect(planTemplateFileName('projects', 'xlsx')).toBe(
      'strapla-plan-projects-template.xlsx',
    );
    expect(planTemplateFileName('project-year-allocations', 'csv')).toBe(
      'strapla-plan-project-year-allocations-template.csv',
    );
    expect(planTemplateFileName('strategic-initiatives', 'csv')).toBe(
      'strapla-plan-strategic-initiatives-template.csv',
    );
    expect(planTemplateFileName('recurring-ops', 'csv')).toBe(
      'strapla-plan-recurring-ops-template.csv',
    );
  });
});

function cellTexts(sheet: ExcelJS.Worksheet | undefined): string[] {
  if (!sheet) return [];
  const texts: string[] = [];
  sheet.eachRow((row) => {
    row.eachCell((cell) => {
      if (cell.value !== null && cell.value !== undefined) texts.push(String(cell.text));
    });
  });
  return texts;
}
