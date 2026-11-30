import ExcelJS from 'exceljs';
import type { DeclaredImportField, ImportFieldType } from './types.ts';

/**
 * Shared template generation for the CSV/XLSX imports (W3a). The same declared
 * field list feeds both writers and the parser, so a template can never drift
 * from the parser. Templates carry the headers, the documented reason convention
 * and an example row; example values in CSV are commented out so the template
 * itself never imports as data.
 */

const TYPE_RULES: Record<ImportFieldType, string> = {
  text: 'any text; required columns must not be blank',
  number: 'whole, non-negative number; dots may group thousands (1.234.567)',
  date: 'YYYY-MM-DD (DD/MM/YYYY is also accepted)',
};

export interface ImportTemplateOptions {
  /** The declared columns, owner columns included. */
  fields: readonly DeclaredImportField[];
  /** Stable data-set id shown under the title (for example "annual-programs"). */
  dataSetId: string;
  dataSetTitle: string;
  dataSetDescription: string;
  /** Product line at the top, for example "Strapla opening-balance import". */
  productLabel: string;
  /** The load-reason convention the reference column should follow. */
  reasonConvention: string;
  /**
   * Extra "How to fill this template" lines, appended after the standard ones.
   * The plan-data import uses one to explain the data-set order and the year
   * close cycle.
   */
  extraInstructions?: readonly string[];
}

/** The CSV template: a commented instruction block, then the header row. */
export function buildImportCsvTemplate(options: ImportTemplateOptions): string {
  const fields = options.fields;
  const exampleRow = fields.map((field) => escapeCsv(field.example)).join(',');
  const headerRow = fields.map((field) => escapeCsv(field.label)).join(',');

  const lines = [
    `# ${options.productLabel} — ${options.dataSetTitle}`,
    `# Data set: ${options.dataSetId} · ${fields.length} columns · generated from the declared field list.`,
    `# ${options.dataSetDescription}`,
    '#',
    '# Type rules:',
    ...entryOf(TYPE_RULES).map(([type, rule]) => `#   ${type} — ${rule}.`),
    ...customNumberRuleLines(fields),
    ...(options.extraInstructions ?? []).map((line) => `# ${line}`),
    '#',
    `# Load reason convention: ${options.reasonConvention}`,
    '#',
    '# Lines starting with # are ignored. Keep this block or delete it.',
    '# Do not rename or add columns: undeclared columns are rejected (order does not matter).',
    '#',
    '# Columns:',
    ...fields.map(
      (field) =>
        `#   ${field.label} — ${field.description} (${field.type}, ${
          field.required ? 'required' : 'optional'
        })`,
    ),
    '#',
    '# Example row (commented out — replace the values, then remove the leading #):',
    `# ${exampleRow}`,
    '#',
    headerRow,
  ];

  return `${lines.join('\r\n')}\r\n`;
}

/**
 * A custom-field `number` column does not follow the Rupiah rule: it is parsed
 * by the record form's typed parser (signed whole digits, no grouping), so the
 * template says so whenever the registry contributes one.
 */
function customNumberRuleLines(fields: readonly DeclaredImportField[]): string[] {
  if (!fields.some((field) => field.owner && field.type === 'number')) return [];
  return [
    '#   custom-field number — whole number, digits only, an optional minus (the record form rule)',
  ];
}

/** The XLSX template: an Instructions sheet plus the Data sheet. */
export async function buildImportXlsxTemplate(
  options: ImportTemplateOptions,
): Promise<Uint8Array> {
  const fields = options.fields;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Strapla';
  workbook.created = new Date();
  workbook.modified = new Date();

  const instructions = workbook.addWorksheet('Instructions');
  instructions.columns = [
    { key: 'column', width: 38 },
    { key: 'type', width: 12 },
    { key: 'required', width: 12 },
    { key: 'description', width: 70 },
    { key: 'example', width: 42 },
  ];

  const title = instructions.addRow([`${options.productLabel} — ${options.dataSetTitle}`]);
  title.font = { bold: true, size: 14 };
  instructions.addRow([options.dataSetDescription]);
  instructions.addRow([
    `Data set: ${options.dataSetId} · ${fields.length} columns · generated from the declared field list.`,
  ]);
  instructions.addRow([]);

  const howTo = instructions.addRow(['How to fill this template']);
  howTo.font = { bold: true };
  for (const line of [
    '1. Fill the Data sheet. Row 1 is the header; one record per row; no blank rows inside the data.',
    '2. Do not rename or add columns on the Data sheet: undeclared columns are rejected. Column order does not matter.',
    `3. Types: ${entryOf(TYPE_RULES)
      .map(([type, rule]) => `${type} = ${rule}`)
      .join('; ')}.${customNumberRuleLines(fields).length > 0 ? ' A custom-field number column uses the record form rule instead: whole digits with an optional minus, no thousands separators.' : ''}`,
    `4. Load reason convention: ${options.reasonConvention}`,
    '5. Amounts are whole Rupiah. Extra custom-field columns come from the registry (Administration → Custom fields), not from this sheet.',
    ...(options.extraInstructions ?? []),
  ]) {
    instructions.addRow([line]);
  }
  instructions.addRow([]);

  const columnsHeader = instructions.addRow(['Column', 'Type', 'Required', 'Description', 'Example']);
  columnsHeader.font = { bold: true };
  for (const field of fields) {
    instructions.addRow([
      field.label,
      field.type,
      field.required ? 'required' : 'optional',
      field.description,
      field.example,
    ]);
  }
  instructions.addRow([]);

  const exampleTitle = instructions.addRow(['Example row']);
  exampleTitle.font = { bold: true };
  instructions.addRow(fields.map((field) => field.label));
  instructions.addRow(fields.map((field) => field.example));

  const data = workbook.addWorksheet('Data');
  data.columns = fields.map((field) => ({
    header: field.label,
    key: field.name,
    width: Math.max(18, Math.min(42, field.label.length + 4)),
  }));
  data.getRow(1).font = { bold: true };
  data.views = [{ state: 'frozen', ySplit: 1 }];

  const buffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(buffer);
}

function entryOf(rules: Record<ImportFieldType, string>): Array<[ImportFieldType, string]> {
  return Object.entries(rules) as Array<[ImportFieldType, string]>;
}

function escapeCsv(value: string): string {
  if (/[",\r\n]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}
