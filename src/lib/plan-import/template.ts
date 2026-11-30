import {
  planImportFieldList,
  planImportReasonConvention,
  PLAN_IMPORT_DATA_SETS,
  type PlanImportDataSetId,
} from './field-list.ts';
import type { ImportField } from '../import/types.ts';
import {
  buildImportCsvTemplate,
  buildImportXlsxTemplate,
} from '../import/template.ts';

/**
 * Plan-data import templates (#110). The writer itself is shared with the
 * opening-balance load (`src/lib/import/template.ts`); this module supplies the
 * plan data set, the reason convention for the target fiscal year and the one
 * instruction that describes the import cycle.
 */

/** The dependency order and the year-close ordering, stated in every template. */
const DATA_SET_ORDER_INSTRUCTION =
  'Data sets are imported in dependency order: annual programs, then projects, then project year allocations. Import before closing the previous fiscal year.';

export interface PlanTemplateOptions {
  dataSet: PlanImportDataSetId;
  /** The fiscal year the draft annual plan belongs to (for example 2028). */
  fiscalYear: number;
  /** Owner-added columns; defaults to the committed field list config. */
  ownerColumns?: readonly ImportField[];
}

export function planTemplateFileName(
  dataSet: PlanImportDataSetId,
  format: 'csv' | 'xlsx',
): string {
  return `strapla-plan-${dataSet}-template.${format}`;
}

function templateOptions(options: PlanTemplateOptions) {
  const dataSet = PLAN_IMPORT_DATA_SETS[options.dataSet];
  return {
    fields: planImportFieldList(options.dataSet, options.ownerColumns),
    dataSetId: dataSet.id,
    dataSetTitle: dataSet.title,
    dataSetDescription: dataSet.description,
    productLabel: 'Strapla plan-data import',
    reasonConvention: planImportReasonConvention(options.fiscalYear),
    extraInstructions: [DATA_SET_ORDER_INSTRUCTION],
  };
}

export function buildPlanCsvTemplate(options: PlanTemplateOptions): string {
  return buildImportCsvTemplate(templateOptions(options));
}

export async function buildPlanXlsxTemplate(
  options: PlanTemplateOptions,
): Promise<Uint8Array> {
  return buildImportXlsxTemplate(templateOptions(options));
}
