import {
  planImportFieldList,
  type PlanImportDataSetId,
} from './field-list.ts';
import { inspectImportBytes, parseImportBytes } from '../import/parse.ts';
import type {
  ImportField,
  ImportInspection,
  ParseResult,
} from '../import/types.ts';

/**
 * Plan-data import parser (#110). The reading and field-driven validation live in
 * the shared import framework (`src/lib/import/parse.ts`) because the opening
 * load uses the same machinery; this module resolves the plan data set's
 * declared field list (plus the owner columns) and delegates.
 */

export type { ParseError, ParsedRow, ParsedValue, ParseResult } from '../import/types.ts';

/** Full validation view: every error, plus the rows that did validate. */
export type PlanImportInspection = ImportInspection;

export interface ParseOptions {
  dataSet: PlanImportDataSetId;
  /** File bytes. A string is treated as CSV text (convenient for tests and harnesses). */
  bytes: Uint8Array | ArrayBuffer | string;
  /** Owner-added columns; defaults to the committed field list config. */
  ownerColumns?: readonly ImportField[];
}

export async function parsePlanImport(options: ParseOptions): Promise<ParseResult> {
  return parseImportBytes({
    fields: planImportFieldList(options.dataSet, options.ownerColumns),
    bytes: options.bytes,
  });
}

export async function inspectPlanImport(options: ParseOptions): Promise<PlanImportInspection> {
  return inspectImportBytes({
    fields: planImportFieldList(options.dataSet, options.ownerColumns),
    bytes: options.bytes,
  });
}

/** Re-exported so a field-list consumer can type its own arrays without a second path. */
export type { ImportField };
