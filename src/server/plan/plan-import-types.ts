import type { PlanImportDataSetId } from '@/lib/plan-import/field-list';
import type { ParseError } from '@/lib/plan-import/parse';

/**
 * State returned by the plan-data import action to the import surface (#110).
 *
 * `invalid` carries every row error of the file (the load writes nothing);
 * `valid` is a dry run's verdict with the rows the load would create. Only a
 * `load` intent that passes both can write.
 */
export type PlanImportState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | {
      status: 'invalid';
      dataSet: PlanImportDataSetId;
      reference: string;
      errors: ParseError[];
    }
  | {
      status: 'valid';
      dataSet: PlanImportDataSetId;
      reference: string;
      rowCount: number;
      preview: string[];
    };
