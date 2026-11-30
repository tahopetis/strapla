import {
  openingFieldList,
  type OpeningDataSetId,
  type OpeningField,
} from './field-list.ts';
import { inspectImportBytes, parseImportBytes } from '../import/parse.ts';
import type { ImportField, ImportInspection, ParseResult } from '../import/types.ts';

/**
 * Opening-balance import parser (W3a). The reading and field-driven validation
 * live in the shared import framework (`src/lib/import/parse.ts`) because the
 * recurring plan-data import uses the same machinery; this module resolves the
 * opening data set's declared field list (plus the owner columns) and delegates.
 */

export type { ParseError, ParsedRow, ParsedValue, ParseResult } from '../import/types.ts';

/** Full validation view: every error, plus the rows that did validate. */
export type OpeningImportInspection = ImportInspection;

export interface ParseOptions {
  dataSet: OpeningDataSetId;
  /** File bytes. A string is treated as CSV text (convenient for tests and harnesses). */
  bytes: Uint8Array | ArrayBuffer | string;
  /** Owner-added columns; defaults to the committed field list config. */
  ownerColumns?: readonly OpeningField[];
}

export async function parseOpeningImport(options: ParseOptions): Promise<ParseResult> {
  return parseImportBytes({
    fields: openingFieldList(options.dataSet, options.ownerColumns),
    bytes: options.bytes,
  });
}

export async function inspectOpeningImport(
  options: ParseOptions,
): Promise<OpeningImportInspection> {
  return inspectImportBytes({
    fields: openingFieldList(options.dataSet, options.ownerColumns),
    bytes: options.bytes,
  });
}

/** Re-exported so a field-list consumer can type its own arrays without a second path. */
export type { ImportField };
