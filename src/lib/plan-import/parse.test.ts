import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { type PlanImportDataSetId } from './field-list';
import type { ImportField } from '../import/types';
import { parsePlanImport } from './parse';
import { buildPlanCsvTemplate } from './template';

const PROGRAM_HEADER =
  'Code,Name,Intended strategic initiative code,Continuation program code,Capex budget,Opex budget,Notes';
const PROJECT_HEADER =
  'Code,Name,External reference,Owner,Description,Start fiscal year,End fiscal year,Full-life allocated budget,Submitted price,Final deal price,Intended program code,Ijin prinsip document number,Ijin prinsip document date,Ijin prinsip approved amount,Ijin prinsip approver,Ijin prinsip document link,Ijin prinsip notes';
const ALLOCATION_HEADER =
  'Project code,Capex allocation,Opex allocation,Notes';

function parseCsv(csv: string, dataSet: PlanImportDataSetId = 'annual-programs') {
  return parsePlanImport({ dataSet, bytes: csv });
}

function errorsOf(result: Awaited<ReturnType<typeof parsePlanImport>>) {
  if (result.ok) throw new Error('expected the parse to fail');
  return result.errors;
}

describe('parsePlanImport — a good CSV file', () => {
  it('returns typed rows with their line numbers', async () => {
    const result = await parseCsv(
      [
        PROGRAM_HEADER,
        'PRG-2028-001,Platform modernisation,SI-01,PRG-2027-001,1500000000,400000000,Imported with the FY2028 draft.',
        'PRG-2028-002,"Service catalogue, tier 2",SI-02,,1000000,0,',
      ].join('\r\n'),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({
      line: 2,
      values: {
        code: 'PRG-2028-001',
        name: 'Platform modernisation',
        owner: null,
        intendedSiCode: 'SI-01',
        continuationProgramCode: 'PRG-2027-001',
        capexBudget: 1_500_000_000,
        opexBudget: 400_000_000,
        notes: 'Imported with the FY2028 draft.',
      },
    });
    expect(result.rows[1]).toEqual({
      line: 3,
      values: {
        code: 'PRG-2028-002',
        name: 'Service catalogue, tier 2',
        owner: null,
        intendedSiCode: 'SI-02',
        continuationProgramCode: null,
        capexBudget: 1_000_000,
        opexBudget: 0,
        notes: null,
      },
    });
  });

  it('matches columns by header, not by position', async () => {
    const result = await parseCsv(
      [
        'Notes,Code,Opex budget,Name,Capex budget,Intended strategic initiative code',
        'Draft,PRG-2028-001,400000000,Platform,1500000000,SI-01',
      ].join('\r\n'),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]?.values).toMatchObject({
      code: 'PRG-2028-001',
      name: 'Platform',
      capexBudget: 1_500_000_000,
      opexBudget: 400_000_000,
      notes: 'Draft',
    });
  });

  it('maps a full projects row, every optional column included', async () => {
    const row = [
      'PRJ-2028-001',
      'Core network',
      'DIPA-2028-014',
      'Network Manager',
      'Replace the core switches.',
      '2028',
      '2030',
      '1500000000',
      '1450000000',
      '1420000000',
      'PRG-2028-001',
      '002/IP/2028',
      '2028-01-15',
      '1420000000',
      'Board of Directors',
      'https://example.go.id/ijin-prinsip/002-IP-2028',
      'Approved with conditions.',
    ].join(',');
    const result = await parsePlanImport({
      dataSet: 'projects',
      bytes: `${PROJECT_HEADER}\r\n${row}\r\n`,
      ownerColumns: [],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]?.values).toEqual({
      code: 'PRJ-2028-001',
      name: 'Core network',
      externalReference: 'DIPA-2028-014',
      owner: 'Network Manager',
      description: 'Replace the core switches.',
      startFiscalYear: 2028,
      endFiscalYear: 2030,
      allocatedBudgetFullLife: 1_500_000_000,
      submittedPrice: 1_450_000_000,
      finalDealPrice: 1_420_000_000,
      intendedProgramCode: 'PRG-2028-001',
      ijinDocumentNumber: '002/IP/2028',
      ijinDocumentDate: '2028-01-15',
      ijinApprovedAmount: 1_420_000_000,
      ijinApprover: 'Board of Directors',
      ijinDocumentUrl: 'https://example.go.id/ijin-prinsip/002-IP-2028',
      ijinNotes: 'Approved with conditions.',
    });
  });

  it('accepts a quoted value containing a newline and keeps later line numbers right', async () => {
    const result = await parseCsv(
      [
        PROGRAM_HEADER,
        'PRG-2028-001,Platform,SI-01,,100,0,"First line',
        'second line"',
        'BAD,Name,SI-01,,not-a-number,0,',
      ].join('\n'),
    );

    const errors = errorsOf(result);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 4, column: 'Capex budget' });
  });

  it('fills columns that are absent from the file with null', async () => {
    const result = await parseCsv(
      'Code,Name,Intended strategic initiative code,Capex budget,Opex budget\r\nPRG-2028-001,Platform,SI-01,1000,250',
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]?.values).toEqual({
      code: 'PRG-2028-001',
      name: 'Platform',
      owner: null,
      intendedSiCode: 'SI-01',
      continuationProgramCode: null,
      capexBudget: 1000,
      opexBudget: 250,
      notes: null,
    });
  });

  it('maps the optional Owner column of an annual program row', async () => {
    const result = await parseCsv(
      [
        'Code,Name,Owner,Intended strategic initiative code,Capex budget,Opex budget',
        'PRG-2028-001,Platform,Head of IT,SI-01,1000,250',
      ].join('\r\n'),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows[0]?.values.owner).toBe('Head of IT');
  });

  it('ignores comment and blank lines, preserving physical line numbers', async () => {
    const result = await parseCsv(
      [
        '# generated template',
        '#',
        '',
        PROGRAM_HEADER,
        '',
        'PRG-2028-001,Platform,SI-01,,1000,0,',
        'BAD,Name,SI-01,,abc,0,',
      ].join('\r\n'),
    );

    const errors = errorsOf(result);
    expect(errors[0]).toMatchObject({ line: 7, column: 'Capex budget' });
  });

  it('parses a header-only template as zero rows', async () => {
    const result = await parseCsv(`${PROGRAM_HEADER}\r\n`);
    expect(result).toEqual({ ok: true, rows: [] });
  });

  it('strips a UTF-8 BOM', async () => {
    const result = await parseCsv(`\uFEFF${PROGRAM_HEADER}\r\nPRG-2028-001,Platform,SI-01,,1000,0,`);
    expect(result.ok).toBe(true);
  });
});

describe('parsePlanImport — unknown and missing columns', () => {
  it('rejects an undeclared column instead of dropping it', async () => {
    const errors = errorsOf(
      await parseCsv(`${PROGRAM_HEADER},Cost centre\r\nPRG-2028-001,Platform,SI-01,,1000,0,,CC-1`),
    );
    expect(errors).toContainEqual({
      line: 1,
      column: 'Cost centre',
      message:
        'Unknown column "Cost centre". Add it to the declared field list or remove it from the file.',
    });
  });

  it('rejects a duplicate column header', async () => {
    const errors = errorsOf(
      await parseCsv(`${PROGRAM_HEADER},Name\r\nPRG-2028-001,Platform,SI-01,,1000,0,,again`),
    );
    expect(errors).toContainEqual({
      line: 1,
      column: 'Name',
      message: 'Duplicate column "Name".',
    });
  });

  it('rejects a file that is missing a required column', async () => {
    const errors = errorsOf(await parseCsv('Code,Name\r\nPRG-2028-001,Platform'));
    expect(errors).toContainEqual({
      line: 1,
      column: 'Capex budget',
      message: 'Missing required column "Capex budget".',
    });
    // The intended-parent hint is optional (#129): its absence is not a
    // file-level error, the wizard simply starts with no pre-selected parent.
    expect(errors.map((error) => error.column)).not.toContain(
      'Intended strategic initiative code',
    );
  });

  it('rejects a row with more values than declared columns', async () => {
    const errors = errorsOf(
      await parseCsv(`${PROGRAM_HEADER}\r\nPRG-2028-001,Platform,SI-01,,1000,0,,extra`),
    );
    expect(errors).toContainEqual({
      line: 2,
      column: 'Row',
      message: 'The row has 8 values but the file declares 7 columns.',
    });
  });

  it('rejects a data cell with no column header above it', async () => {
    const errors = errorsOf(
      await parseCsv(`${PROGRAM_HEADER},\r\nPRG-2028-001,Platform,SI-01,,1000,0,,CC-1`),
    );
    expect(errors[0]).toMatchObject({ line: 2, column: 'Row' });
  });

  it('reports an empty file', async () => {
    const errors = errorsOf(await parseCsv(''));
    expect(errors).toEqual([{ line: 1, column: 'File', message: 'The file is empty.' }]);
  });
});

describe('parsePlanImport — declared types', () => {
  it('parses money columns: digits, grouped thousands, spaces and an Rp prefix', async () => {
    for (const input of ['1234567', '1.234.567', '1 234 567', 'Rp 1.234.567', 'Rp1234567']) {
      const result = await parseCsv(
        `${PROGRAM_HEADER}\r\nPRG-2028-001,Platform,SI-01,,${input},0,`,
      );
      expect(result.ok, input).toBe(true);
      if (result.ok) expect(result.rows[0]?.values.capexBudget).toBe(1_234_567);
    }
  });

  it('rejects money values that are not whole, non-negative Rupiah', async () => {
    for (const [input, message] of [
      ['abc', 'Capex budget must be a whole, non-negative number (got "abc").'],
      ['-5', 'Capex budget must be a whole, non-negative number (got "-5").'],
      ['1.5', 'Capex budget must be a whole, non-negative number (got "1.5").'],
    ] as const) {
      const errors = errorsOf(
        await parseCsv(`${PROGRAM_HEADER}\r\nPRG-2028-001,Platform,SI-01,,${input},0,`),
      );
      expect(errors).toContainEqual({ line: 2, column: 'Capex budget', message });
    }
  });

  it('parses fiscal-year columns with the integer rule, not the money rule', async () => {
    const header =
      'Code,Name,Start fiscal year,End fiscal year,Full-life allocated budget,Intended program code';
    const result = await parsePlanImport({
      dataSet: 'projects',
      bytes: `${header}\r\nPRJ-2028-001,Core network,2028,2030,1000,PRG-2028-001`,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows[0]?.values.startFiscalYear).toBe(2028);
      expect(result.rows[0]?.values.endFiscalYear).toBe(2030);
    }

    // Grouping is a money form; a custom-field number column accepts digits only.
    const errors = errorsOf(
      await parsePlanImport({
        dataSet: 'projects',
        bytes: `${header}\r\nPRJ-2028-001,Core network,2.028,2030,1000,PRG-2028-001`,
      }),
    );
    expect(errors).toContainEqual({
      line: 2,
      column: 'Start fiscal year',
      message: 'Start fiscal year must be a whole number (digits only).',
    });
  });

  it('parses dates in ISO and Indonesian order, returning ISO', async () => {
    const header =
      'Code,Name,Start fiscal year,End fiscal year,Full-life allocated budget,Intended program code,Ijin prinsip document date';
    for (const [input, expected] of [
      ['2028-01-15', '2028-01-15'],
      ['15/01/2028', '2028-01-15'],
      ['1/1/2028', '2028-01-01'],
    ] as const) {
      const result = await parsePlanImport({
        dataSet: 'projects',
        bytes: `${header}\r\nPRJ-2028-001,Core network,2028,2030,1000,PRG-2028-001,${input}`,
      });
      expect(result.ok, input).toBe(true);
      if (result.ok) expect(result.rows[0]?.values.ijinDocumentDate).toBe(expected);
    }
  });

  it('rejects impossible or malformed dates with their line', async () => {
    const header =
      'Code,Name,Start fiscal year,End fiscal year,Full-life allocated budget,Intended program code,Ijin prinsip document date';
    for (const input of ['2028-02-30', '31/02/2028', '2028-1-5', 'tomorrow', '2028-13-01']) {
      const errors = errorsOf(
        await parsePlanImport({
          dataSet: 'projects',
          bytes: `${header}\r\nPRJ-2028-001,Core network,2028,2030,1000,PRG-2028-001,${input}`,
        }),
      );
      expect(errors[0]).toMatchObject({ line: 2, column: 'Ijin prinsip document date' });
      expect(errors[0]?.message).toContain('must be a date');
    }
  });

  it('rejects a blank required column and accepts a blank optional one', async () => {
    const errors = errorsOf(
      await parseCsv(`${PROGRAM_HEADER}\r\n,Platform,SI-01,,1000,0,`),
    );
    expect(errors).toEqual([{ line: 2, column: 'Code', message: 'Code is required.' }]);
    const ok = await parseCsv(`${PROGRAM_HEADER}\r\nPRG-2028-001,Platform,SI-01,,1000,0,,`);
    expect(ok.ok).toBe(true);
  });

  it('reports every bad row, by line, in one pass', async () => {
    const errors = errorsOf(
      await parseCsv(
        [
          PROGRAM_HEADER,
          'PRG-2028-001,Platform,SI-01,,abc,0,',
          'PRG-2028-002,Platform,SI-01,,1000,0,',
          'PRG-2028-003,,SI-01,,-1,0,',
        ].join('\r\n'),
      ),
    );
    expect(errors.map((error) => error.line)).toEqual([2, 4, 4]);
  });

  it('returns no rows when any row fails', async () => {
    const result = await parseCsv(
      [PROGRAM_HEADER, 'PRG-2028-001,Platform,SI-01,,1000,0,', 'BAD,Name,SI-01,,abc,0,'].join(
        '\r\n',
      ),
    );
    expect(result).toMatchObject({ ok: false });
    expect('rows' in result).toBe(false);
  });
});

describe('parsePlanImport — XLSX', () => {
  it('reads the Data sheet, including numeric and date cells', async () => {
    const workbook = new ExcelJS.Workbook();
    const data = workbook.addWorksheet('Data');
    data.addRow([
      'Code',
      'Name',
      'Start fiscal year',
      'End fiscal year',
      'Full-life allocated budget',
      'Intended program code',
      'Ijin prinsip document date',
    ]);
    data.addRow([
      'PRJ-2028-001',
      'Core network',
      2028,
      2030,
      1_500_000_000,
      'PRG-2028-001',
      new Date(Date.UTC(2028, 0, 15)),
    ]);
    data.addRow([
      'PRJ-2028-002',
      'Edge servers',
      2028,
      2028,
      1_000_000,
      'PRG-2028-002',
      new Date(Date.UTC(2028, 3, 1)),
    ]);
    const bytes = new Uint8Array(await workbook.xlsx.writeBuffer());

    const result = await parsePlanImport({ dataSet: 'projects', bytes });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({
      line: 2,
      values: expect.objectContaining({
        code: 'PRJ-2028-001',
        startFiscalYear: 2028,
        allocatedBudgetFullLife: 1_500_000_000,
        ijinDocumentDate: '2028-01-15',
      }),
    });
    expect(result.rows[1]?.line).toBe(3);
  });

  it('reports a bad cell by spreadsheet row number', async () => {
    const workbook = new ExcelJS.Workbook();
    const data = workbook.addWorksheet('Data');
    data.addRow([
      'Code',
      'Name',
      'Intended strategic initiative code',
      'Capex budget',
      'Opex budget',
    ]);
    data.addRow(['PRG-2028-001', 'Platform', 'SI-01', 1000, 0]);
    data.addRow(['PRG-2028-002', 'Catalogue', 'SI-01', -5, 0]);
    const result = await parsePlanImport({
      dataSet: 'annual-programs',
      bytes: new Uint8Array(await workbook.xlsx.writeBuffer()),
    });

    const errors = errorsOf(result);
    expect(errors).toEqual([
      {
        line: 3,
        column: 'Capex budget',
        message: 'Capex budget must be a whole, non-negative number.',
      },
    ]);
  });

  it('reads an allocation workbook', async () => {
    const workbook = new ExcelJS.Workbook();
    const data = workbook.addWorksheet('Data');
    data.addRow(ALLOCATION_HEADER.split(','));
    data.addRow(['PRJ-2028-001', 300_000_000, 120_000_000, 'Initial FY2028 allocation.']);
    const result = await parsePlanImport({
      dataSet: 'project-year-allocations',
      bytes: new Uint8Array(await workbook.xlsx.writeBuffer()),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows[0]?.values).toEqual({
        projectCode: 'PRJ-2028-001',
        allocationCapex: 300_000_000,
        allocationOpex: 120_000_000,
        notes: 'Initial FY2028 allocation.',
      });
    }
  });

  it('reads a recurring-ops workbook', async () => {
    const workbook = new ExcelJS.Workbook();
    const data = workbook.addWorksheet('Data');
    data.addRow(['Code', 'Name', 'Category', 'Owner', 'Opex budget', 'Opex carry-in', 'Notes']);
    data.addRow([
      'RO-2028-001',
      'Leased lines 2028',
      'Connectivity',
      'Head of IT',
      200_000_000,
      40_000_000,
      'Existing contract.',
    ]);
    const result = await parsePlanImport({
      dataSet: 'recurring-ops',
      bytes: new Uint8Array(await workbook.xlsx.writeBuffer()),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rows[0]?.values).toEqual({
        code: 'RO-2028-001',
        name: 'Leased lines 2028',
        category: 'Connectivity',
        owner: 'Head of IT',
        opexBudget: 200_000_000,
        carryInOpex: 40_000_000,
        notes: 'Existing contract.',
      });
    }
  });

  it('reports a workbook without a Data sheet', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Sheet1').addRow(['Code']);
    const result = await parsePlanImport({
      dataSet: 'annual-programs',
      bytes: new Uint8Array(await workbook.xlsx.writeBuffer()),
    });

    const errors = errorsOf(result);
    expect(errors[0]?.message).toContain('Data');
  });
});

describe('parsePlanImport — owner-added columns, template round trip', () => {
  const ownerColumn: ImportField = {
    name: 'procurementMethod',
    label: 'Procurement method',
    type: 'text',
    required: true,
    description: 'Owner-added column: how the project is procured.',
    example: 'Tender',
  };

  // The 17 app-owned project columns, then the owner-added column as the 18th.
  const projectRow = [
    'PRJ-2028-001',
    'Core network',
    '', // external reference
    '', // owner
    '', // description
    '2028',
    '2030',
    '1500000000',
    '', // submitted price
    '', // final deal price
    'PRG-2028-001',
    '', // ijin document number
    '', // ijin document date
    '', // ijin approved amount
    '', // ijin approver
    '', // ijin document link
    '', // ijin notes
    'Tender',
  ].join(',');

  it('parses an owner-added typed column when it is declared', async () => {
    const csv = `${buildPlanCsvTemplate({ dataSet: 'projects', fiscalYear: 2028, ownerColumns: [ownerColumn] })}${projectRow}\r\n`;
    const result = await parsePlanImport({
      dataSet: 'projects',
      bytes: csv,
      ownerColumns: [ownerColumn],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.rows[0]?.values.procurementMethod).toBe('Tender');
  });

  it('rejects an owner column that is not part of the declared field list', async () => {
    // The Procurement method custom column is not a committed column on annual programs, so it is undeclared.
    const template = buildPlanCsvTemplate({
      dataSet: 'annual-programs',
      fiscalYear: 2028,
      ownerColumns: [ownerColumn],
    });
    const headerLine =
      template
        .split('\r\n')
        .findIndex((line) => !line.startsWith('#') && line.includes('Procurement method')) + 1;
    const row = 'PRG-2028-009,Service catalogue,SI-01,,,,,Tender';
    const errors = errorsOf(
      await parsePlanImport({ dataSet: 'annual-programs', bytes: `${template}${row}\r\n` }),
    );
    expect(errors[0]).toMatchObject({ line: headerLine, column: 'Procurement method' });
  });

  it('leaves a missing required registry-column value to the planner instead of rejecting the file', async () => {
    const header =
      'Code,Name,Start fiscal year,End fiscal year,Full-life allocated budget,Intended program code';
    const result = await parsePlanImport({
      dataSet: 'projects',
      bytes: `${header}\r\nPRJ-2028-001,Core network,2028,2030,1000,PRG-2028-001`,
      // The registry adapter marks its columns as row-checked.
      ownerColumns: [{ ...ownerColumn, headerRequired: false }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.rows[0]?.values.procurementMethod).toBeNull();
  });

  it('validates the owner-added column by its declared type', async () => {
    const riskScore: ImportField = {
      ...ownerColumn,
      name: 'riskScore',
      label: 'Risk score',
      type: 'number',
      example: '10',
    };
    const header = `${PROGRAM_HEADER},Risk score`;
    const result = await parsePlanImport({
      dataSet: 'annual-programs',
      bytes: `${header}\r\nPRG-2028-001,Platform,SI-01,,1000,0,,high`,
      ownerColumns: [riskScore],
    });
    const errors = errorsOf(result);
    expect(errors).toContainEqual({
      line: 2,
      column: 'Risk score',
      message: 'Risk score must be a whole, non-negative number (got "high").',
    });
  });

  it('parses a custom-field number column with the form rule: signed digits, no grouping', async () => {
    const riskScore: ImportField = {
      ...ownerColumn,
      name: 'riskScore',
      label: 'Risk score',
      type: 'number',
      required: false,
      headerRequired: false,
      numberRule: 'integer',
      example: '10',
    };
    const header = `${PROGRAM_HEADER},Risk score`;

    const accepted = await parsePlanImport({
      dataSet: 'annual-programs',
      bytes: `${header}\r\nPRG-2028-001,Platform,SI-01,,1000,0,,-42`,
      ownerColumns: [riskScore],
    });
    expect(accepted.ok).toBe(true);
    if (accepted.ok) expect(accepted.rows[0]?.values.riskScore).toBe(-42);

    for (const value of ['1.234', 'Rp 100', '1.5']) {
      const errors = errorsOf(
        await parsePlanImport({
          dataSet: 'annual-programs',
          bytes: `${header}\r\nPRG-2028-001,Platform,SI-01,,1000,0,,${value}`,
          ownerColumns: [riskScore],
        }),
      );
      expect(errors[0]).toMatchObject({ line: 2, column: 'Risk score' });
      expect(errors[0]?.message).toContain('whole number');
    }
  });

  it('parses the example row of every generated template', async () => {
    for (const dataSet of [
      'annual-programs',
      'projects',
      'project-year-allocations',
    ] as const) {
      const template = buildPlanCsvTemplate({ dataSet, fiscalYear: 2028 });
      const lines = template.split('\r\n');
      const header = lines.find((line) => line !== '' && !line.startsWith('#'));
      const exampleIndex = lines.findIndex((line) => line.startsWith('# Example row (')) + 1;
      const example = lines[exampleIndex]?.replace(/^# /, '');
      expect(header, dataSet).toBeDefined();
      expect(example, dataSet).toBeDefined();

      const result = await parsePlanImport({
        dataSet,
        bytes: `${header}\r\n${example}\r\n`,
      });
      expect(result.ok, dataSet).toBe(true);
      if (result.ok) expect(result.rows).toHaveLength(1);
    }
  });
});
