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
 * Plan-data import templates (#110, #129). The writer itself is shared with the
 * opening-balance load (`src/lib/import/template.ts`); this module supplies the
 * plan data set, the reason convention for the target fiscal year and the one
 * instruction that describes the import cycle.
 */

/**
 * The dependency order and the year-close ordering, stated in every annual-plan
 * template. The strategic initiative list has its own instruction: it is
 * imported before the annual cycle and its parent is wired in the wizard.
 */
const DATA_SET_ORDER_INSTRUCTION =
  'Data sets are imported in dependency order: annual programs, then projects, then project year allocations. Recurring ops items are independent of those parents. Import before closing the previous fiscal year. The parent of every row (strategic initiative, originating program, or the allocation’s derived program) is wired in the wizard’s third step; recurring ops items have no parent.';

/** The strategic plan's instruction: the list only, wired before the annual cycle. */
const STRATEGIC_DATA_SET_INSTRUCTION =
  'The strategic plan must be a draft. This data set is the initiative list only: every annual program created later is wired to its initiative in the wizard’s third step.';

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
    extraInstructions: [
      dataSet.scope === 'strategic-plan'
        ? STRATEGIC_DATA_SET_INSTRUCTION
        : DATA_SET_ORDER_INSTRUCTION,
    ],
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
