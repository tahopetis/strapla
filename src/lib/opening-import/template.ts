import {
  openingFieldList,
  openingReasonConvention,
  OPENING_DATA_SETS,
  type DeclaredOpeningField,
  type OpeningDataSetId,
  type OpeningField,
} from './field-list.ts';
import {
  buildImportCsvTemplate,
  buildImportXlsxTemplate,
} from '../import/template.ts';

/**
 * Opening-balance import templates (W3a). The writer itself is shared with the
 * recurring plan-data import (`src/lib/import/template.ts`); this module supplies
 * the opening data set and its reason convention.
 */

export interface TemplateOptions {
  dataSet: OpeningDataSetId;
  /** The fiscal year being closed (for example 2026 for the FY2027 cut-over). */
  closingFiscalYear: number;
  /** Owner-added columns; defaults to the committed field list config. */
  ownerColumns?: readonly OpeningField[];
}

export function templateFileName(dataSet: OpeningDataSetId, format: 'csv' | 'xlsx'): string {
  return `strapla-opening-${dataSet}-template.${format}`;
}

function templateOptions(options: TemplateOptions) {
  const dataSet = OPENING_DATA_SETS[options.dataSet];
  return {
    fields: openingFieldList(options.dataSet, options.ownerColumns) as DeclaredOpeningField[],
    dataSetId: dataSet.id,
    dataSetTitle: dataSet.title,
    dataSetDescription: dataSet.description,
    productLabel: 'Strapla opening-balance import',
    reasonConvention: openingReasonConvention(options.closingFiscalYear),
  };
}

export function buildCsvTemplate(options: TemplateOptions): string {
  return buildImportCsvTemplate(templateOptions(options));
}

export async function buildXlsxTemplate(options: TemplateOptions): Promise<Uint8Array> {
  return buildImportXlsxTemplate(templateOptions(options));
}
