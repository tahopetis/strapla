/**
 * The shared vocabulary of the CSV/XLSX import framework (W3a).
 *
 * Two importers use it: the one-time opening-balance load and the recurring
 * plan-data import (annual programs, projects, project year allocations). The
 * field list, the template and the parser are all driven by these declarations,
 * so a template can never drift from the parser, and the parser stays
 * database-free so a dry-run CLI can reuse it.
 */

export type ImportFieldType = 'text' | 'number' | 'date';

/** One declared column of an import data set. */
export interface ImportField {
  /**
   * Key used in parsed rows and in code. The committed owner column uses its
   * stable name; the server's registry columns use the registry id (also the
   * `custom_field_values` key), so an administrator rename never changes it.
   */
  name: string;
  /** Column header shown in the generated CSV/XLSX template. */
  label: string;
  type: ImportFieldType;
  required: boolean;
  /**
   * Whether a missing column header fails the whole file when `required` is set.
   * Defaults to true. The live custom-field registry sets it to false: a file may
   * predate the field, and the load planner then fails each row that has no value
   * with that row's line (the error belongs to the row, not to the file).
   */
  headerRequired?: boolean;
  /**
   * How a `number` column is validated. `money` (the default) requires whole,
   * non-negative Rupiah and tolerates thousands separators; `integer` uses the
   * custom-field form rule instead (digits with an optional minus, no grouping),
   * so a value the record form accepts is importable. Only meaningful with
   * `type: 'number'`; the live registry sets it to `integer` (custom fields never
   * enter money rules).
   */
  numberRule?: 'money' | 'integer';
  /** Shown in the template instructions; use the domain vocabulary. */
  description: string;
  /** Example value rendered into the template example row (always a string). */
  example: string;
}

/** A field as declared after merging app-owned and owner-added columns. */
export interface DeclaredImportField extends ImportField {
  owner: boolean;
}

export interface ParseError {
  /** Physical file line (CSV) or spreadsheet row number (XLSX), 1-based. */
  line: number;
  /** Declared column header, or File / Sheet / Row for file-level problems. */
  column: string;
  message: string;
}

export type ParsedValue = string | number | null;

export interface ParsedRow {
  line: number;
  values: Record<string, ParsedValue>;
}

export type ParseResult =
  | { ok: true; rows: ParsedRow[] }
  | { ok: false; errors: ParseError[] };

/**
 * Full validation view: every error, plus the rows that did validate. A dry run
 * prints a result per line even when the file as a whole is rejected; the
 * `parse…` entry points are the all-or-nothing contract for callers that load.
 */
export interface ImportInspection {
  ok: boolean;
  rows: ParsedRow[];
  errors: ParseError[];
}
