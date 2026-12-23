import { PLAN_IMPORT_DATA_SETS, type PlanImportDataSetId } from '@/lib/plan-import/field-list';
import type { ImportField } from '@/lib/import/types';
import type {
  CustomFieldDefinition,
  CustomFieldEntityType,
} from '@/domain/custom-fields';
import { listCustomFieldDefinitions } from '@/server/custom-fields/data';

/**
 * The plan-data import custom-field columns at runtime (#110).
 *
 * The headless parser and template generator take their owner columns from the
 * committed `PLAN_OWNER_COLUMNS` in `src/lib/plan-import/field-list.ts` (it has
 * no database). On the server the **custom-field registry** is the source of
 * truth: every active field an administrator adds under Administration →
 * Custom fields becomes a column of the matching data set, so it is importable
 * instead of being rejected as an unknown column.
 *
 * This mirrors the opening-import registry bridge
 * (`src/server/plan/opening-import-fields.ts`): the parsed row keeps the
 * registry's stable `key` (the same identifier the committed field list uses;
 * it is suffixed only if an app-owned field name would collide), and the load
 * pairs each column with its registry definition so the definition id — the
 * `custom_field_values` key — is always the one that belongs to that column. The
 * column header is the administrator's display name; if that would repeat an
 * app-owned header, the import appends " (custom field)" so both columns can
 * coexist instead of breaking the whole template.
 */

/** The plan-record entity each plan data set creates. */
const ENTITY_BY_DATA_SET: Record<PlanImportDataSetId, CustomFieldEntityType> = {
  'strategic-initiatives': 'strategic_initiative',
  'annual-programs': 'annual_program',
  projects: 'project',
  'project-year-allocations': 'project_year_allocation',
  'recurring-ops': 'recurring_ops_item',
};

const CUSTOM_HEADER_SUFFIX = ' (custom field)';

export interface PlanCustomField {
  /** Key of the column in the parsed row (the registry key, disambiguated only on collision). */
  column: string;
  /** Header the file actually shows, used when naming the failing column. */
  label: string;
  /** The registry definition; its id keys the stored value. */
  definition: CustomFieldDefinition;
}

export interface PlanImportRegistryFields {
  /** The declared columns the template renders and the parser accepts. */
  columns: ImportField[];
  /** The same entries with their registry definitions, for planning and storage. */
  fields: PlanCustomField[];
}

/**
 * Projects the registry definitions onto the declared import field list, in
 * registry order. App-owned names and headers are reserved first; a registry key
 * or display name that repeats one is suffixed rather than rejected, so an
 * administrator field can never make the template or an import unrunnable.
 *
 * `fiscalYear` only feeds the template example row, whose date follows the
 * target year instead of a hard-coded year.
 */
export function planFieldsFromRegistry(
  dataSet: PlanImportDataSetId,
  definitions: readonly CustomFieldDefinition[],
  fiscalYear: number,
): PlanImportRegistryFields {
  const appOwned = PLAN_IMPORT_DATA_SETS[dataSet].fields;
  const takenNames = new Set(appOwned.map((field) => field.name));
  const takenLabels = new Set(appOwned.map((field) => field.label.toLowerCase()));

  const columns: ImportField[] = [];
  const fields: PlanCustomField[] = [];

  for (const definition of definitions) {
    const column = toPlanColumn(definition, fiscalYear, takenNames, takenLabels);
    takenNames.add(column.name);
    takenLabels.add(column.label.toLowerCase());
    columns.push(column);
    fields.push({ column: column.name, label: column.label, definition });
  }

  return { columns, fields };
}

function toPlanColumn(
  field: CustomFieldDefinition,
  fiscalYear: number,
  takenNames: ReadonlySet<string>,
  takenLabels: ReadonlySet<string>,
): ImportField {
  return {
    name: uniqueName(field.key, takenNames),
    label: uniqueLabel(field.name, takenLabels),
    type: field.type,
    required: field.required,
    // A required registry field is enforced per row by the load planner: an
    // import file may have been prepared before the administrator added it.
    headerRequired: false,
    // Custom fields are metadata, never money (G1): their number columns use
    // the form's signed-integer rule, not the Rupiah rule.
    numberRule: field.type === 'number' ? 'integer' : undefined,
    // The template renders both values on one line (a CSV comment and the
    // example row), so collapse any free-text line breaks.
    description: oneLine(field.description),
    example: oneLine(exampleFor(field, fiscalYear)),
  };
}

function uniqueName(key: string, taken: ReadonlySet<string>): string {
  if (!taken.has(key)) return key;
  let candidate = `${key}Custom`;
  let suffix = 2;
  while (taken.has(candidate)) {
    candidate = `${key}Custom${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function uniqueLabel(label: string, taken: ReadonlySet<string>): string {
  if (!taken.has(label.toLowerCase())) return label;
  let candidate = `${label}${CUSTOM_HEADER_SUFFIX}`;
  let suffix = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${label}${CUSTOM_HEADER_SUFFIX} ${suffix}`;
    suffix += 1;
  }
  return candidate;
}

/**
 * The template's example row uses the administrator's example when there is one,
 * so the owner sees a value that belongs to this deployment; otherwise fall back
 * to a type-appropriate placeholder. The value stays on one line because the CSV
 * template renders it as a comment.
 */
function exampleFor(field: CustomFieldDefinition, fiscalYear: number): string {
  if (field.example.trim().length > 0) return field.example;
  if (field.type === 'number') return '0';
  if (field.type === 'date') return `${fiscalYear}-01-01`;
  return 'Example text';
}

function oneLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Loads the active registry for one data set and projects it onto import columns. */
export async function listPlanImportRegistryFields(
  dataSet: PlanImportDataSetId,
  fiscalYear: number,
): Promise<PlanImportRegistryFields> {
  const definitions = await listCustomFieldDefinitions(ENTITY_BY_DATA_SET[dataSet]);
  return planFieldsFromRegistry(dataSet, definitions, fiscalYear);
}
