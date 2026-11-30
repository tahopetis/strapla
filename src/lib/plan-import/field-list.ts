/**
 * The declared plan-data import schema (#110, the import decision).
 *
 * This module is the single source of truth for the recurring plan-data import
 * templates and parser: the CSV/XLSX headers, the type of every column, which
 * columns are required, the description shown to the owner, and the example row.
 *
 * A draft annual plan is built through three data sets in dependency order —
 * **annual programs**, then **projects**, then **project year allocations**
 * (the user guide's cycle: import the data sets, close the previous year, then
 * activate the target year). Each data set depends on the one before it, so a
 * file can refer to a code created by an earlier import.
 *
 * Unlike the one-time opening load, nothing here is an opening balance: the
 * import **creates** new records for the target year and never updates existing
 * ones, and none of the opening figures (`openingAllocated`, `openingCommitted`,
 * `openingSpent`, program carry-in, allocation carry-in) is a column.
 *
 * Owner-added columns are declared in `PLAN_OWNER_COLUMNS` below — committed to
 * the repo and reviewed like configuration. That committed list is what the
 * headless parser/template tooling uses; the server template and load read the
 * live custom-field registry instead (see `src/server/plan/plan-import-fields.ts`),
 * so an administrator-added field is importable without a deployment. Both
 * sources are typed and validated exactly like app-owned columns and never
 * participate in money, remaining or flags (G1/G2/G5/G6).
 */

import type { DeclaredImportField, ImportField } from '../import/types.ts';

export type PlanImportDataSetId = 'annual-programs' | 'projects' | 'project-year-allocations';

export interface PlanImportDataSet {
  id: PlanImportDataSetId;
  title: string;
  description: string;
  /** App-owned columns only; `planImportFieldList` merges the owner columns in. */
  fields: readonly ImportField[];
}

export class PlanFieldListError extends Error {}

const TEXT = 'text' as const;
const NUMBER = 'number' as const;
const DATE = 'date' as const;

const ANNUAL_PROGRAM_FIELDS: readonly ImportField[] = [
  {
    name: 'code',
    label: 'Code',
    type: TEXT,
    required: true,
    description:
      'Unique program code within the target annual plan; the project and allocation data sets refer to it.',
    example: 'PRG-2028-001',
  },
  {
    name: 'name',
    label: 'Name',
    type: TEXT,
    required: true,
    description: 'Program name.',
    example: 'Platform modernisation',
  },
  {
    name: 'siCode',
    label: 'Strategic initiative code',
    type: TEXT,
    required: true,
    description: 'Code of the strategic initiative this program belongs to.',
    example: 'SI-01',
  },
  {
    name: 'continuationProgramCode',
    label: 'Continuation program code',
    type: TEXT,
    required: false,
    description:
      'Optional continuation link to the prior fiscal year program of the same strategic initiative; blank when there is none.',
    example: 'PRG-2027-001',
  },
  {
    name: 'capexBudget',
    label: 'Capex budget (Rp)',
    type: NUMBER,
    required: true,
    description: 'Capex budget of the program for the target year, whole Rupiah.',
    example: '1500000000',
  },
  {
    name: 'opexBudget',
    label: 'Opex budget (Rp)',
    type: NUMBER,
    required: true,
    description: 'Opex budget of the program for the target year, whole Rupiah.',
    example: '400000000',
  },
  {
    name: 'notes',
    label: 'Notes',
    type: TEXT,
    required: false,
    description: 'Free notes for the program.',
    example: 'Imported with the FY2028 plan draft.',
  },
];

const PROJECT_FIELDS: readonly ImportField[] = [
  {
    name: 'code',
    label: 'Code',
    type: TEXT,
    required: true,
    description:
      'Project code, unique across the deployment; the import creates new projects only.',
    example: 'PRJ-2028-001',
  },
  {
    name: 'name',
    label: 'Name',
    type: TEXT,
    required: true,
    description: 'Project name.',
    example: 'Core network replacement',
  },
  {
    name: 'externalReference',
    label: 'External reference',
    type: TEXT,
    required: false,
    description: 'Reference used by the funding documents (for example the DIPA line).',
    example: 'DIPA-2028-014',
  },
  {
    name: 'owner',
    label: 'Owner',
    type: TEXT,
    required: false,
    description: 'Accountable person or role.',
    example: 'Network Manager',
  },
  {
    name: 'description',
    label: 'Description',
    type: TEXT,
    required: false,
    description: 'Short description of the project scope.',
    example: 'Replace the core switches and the distribution layer.',
  },
  {
    name: 'startFiscalYear',
    label: 'Start fiscal year',
    type: NUMBER,
    required: true,
    numberRule: 'integer',
    description: 'First fiscal year of the project; must be inside the plan horizon.',
    example: '2028',
  },
  {
    name: 'endFiscalYear',
    label: 'End fiscal year',
    type: NUMBER,
    required: true,
    numberRule: 'integer',
    description: 'Last fiscal year of the project; on or after the start year.',
    example: '2030',
  },
  {
    name: 'allocatedBudgetFullLife',
    label: 'Full-life allocated budget (Rp)',
    type: NUMBER,
    required: true,
    description: 'Budget allocated to the project over its whole life, whole Rupiah.',
    example: '1500000000',
  },
  {
    name: 'submittedPrice',
    label: 'Submitted price (Rp)',
    type: NUMBER,
    required: false,
    description: 'Highest vendor price submitted for the project.',
    example: '1450000000',
  },
  {
    name: 'finalDealPrice',
    label: 'Final deal price (Rp)',
    type: NUMBER,
    required: false,
    description: 'Negotiated contract value of the project (whole life).',
    example: '1420000000',
  },
  {
    name: 'programCode',
    label: 'Originating program code',
    type: TEXT,
    required: true,
    description: "Code of the target year's annual program the project derives from.",
    example: 'PRG-2028-001',
  },
  {
    name: 'ijinDocumentNumber',
    label: 'Ijin prinsip document number',
    type: TEXT,
    required: false,
    description: 'Document number of the directors’ in-principle approval.',
    example: '002/IP/2028',
  },
  {
    name: 'ijinDocumentDate',
    label: 'Ijin prinsip document date',
    type: DATE,
    required: false,
    description: 'Date of the in-principle approval document.',
    example: '2028-01-15',
  },
  {
    name: 'ijinApprovedAmount',
    label: 'Ijin prinsip approved amount (Rp)',
    type: NUMBER,
    required: false,
    description: 'Amount approved by the directors.',
    example: '1420000000',
  },
  {
    name: 'ijinApprover',
    label: 'Ijin prinsip approver',
    type: TEXT,
    required: false,
    description: 'Who signed the in-principle approval.',
    example: 'Board of Directors',
  },
  {
    name: 'ijinDocumentUrl',
    label: 'Ijin prinsip document link',
    type: TEXT,
    required: false,
    description: 'Link to the approval document (documents are linked, never uploaded).',
    example: 'https://example.go.id/ijin-prinsip/002-IP-2028',
  },
  {
    name: 'ijinNotes',
    label: 'Ijin prinsip notes',
    type: TEXT,
    required: false,
    description: 'Free notes recorded on the in-principle approval.',
    example: 'Approved with the condition that the contract is signed before year end.',
  },
];

const PROJECT_YEAR_ALLOCATION_FIELDS: readonly ImportField[] = [
  {
    name: 'projectCode',
    label: 'Project code',
    type: TEXT,
    required: true,
    description: 'Code of an existing project that is active in the target fiscal year.',
    example: 'PRJ-2028-001',
  },
  {
    name: 'programCode',
    label: 'Annual program code',
    type: TEXT,
    required: true,
    description:
      "Code of the target year's annual program for the project's strategic initiative.",
    example: 'PRG-2028-001',
  },
  {
    name: 'allocationCapex',
    label: 'Capex allocation (Rp)',
    type: NUMBER,
    required: true,
    description: 'Capex allocated to the project for the target year, whole Rupiah.',
    example: '300000000',
  },
  {
    name: 'allocationOpex',
    label: 'Opex allocation (Rp)',
    type: NUMBER,
    required: true,
    description: 'Opex allocated to the project for the target year, whole Rupiah.',
    example: '120000000',
  },
  {
    name: 'notes',
    label: 'Notes',
    type: TEXT,
    required: false,
    description: 'Free notes for the allocation. Carry-in is not a column: the ledger delivers it.',
    example: 'Initial FY2028 allocation.',
  },
];

/** The data sets in dependency order: programs → projects → allocations. */
export const PLAN_IMPORT_DATA_SET_ORDER: readonly PlanImportDataSetId[] = [
  'annual-programs',
  'projects',
  'project-year-allocations',
];

export const PLAN_IMPORT_DATA_SETS: Record<PlanImportDataSetId, PlanImportDataSet> = {
  'annual-programs': {
    id: 'annual-programs',
    title: 'Annual programs',
    description:
      'Annual programs for the target fiscal year, with their strategic initiative, continuation link and capex/opex budgets.',
    fields: ANNUAL_PROGRAM_FIELDS,
  },
  projects: {
    id: 'projects',
    title: 'Projects',
    description:
      'New projects with their originating annual program, full-life figures and ijin prinsip record.',
    fields: PROJECT_FIELDS,
  },
  'project-year-allocations': {
    id: 'project-year-allocations',
    title: 'Project year allocations',
    description:
      "Project year allocations for the target fiscal year, tying each active project to that year's annual program.",
    fields: PROJECT_YEAR_ALLOCATION_FIELDS,
  },
};

/**
 * The committed owner-added columns (the headless source of truth).
 *
 * The server reads the live custom-field registry instead, so this list is only
 * for tooling without a database. The projects data set mirrors the seeded
 * `procurementMethod` custom field, exactly as the opening import does: it keeps
 * the same stable `name`, so the committed template and the registry-built one
 * address the same column.
 */
export const PLAN_OWNER_COLUMNS: Record<PlanImportDataSetId, readonly ImportField[]> = {
  'annual-programs': [],
  projects: [
    {
      name: 'procurementMethod',
      label: 'Procurement method',
      type: TEXT,
      required: false,
      description: 'Owner-added column: how the project is procured (metadata, never money).',
      example: 'Tender',
    },
  ],
  'project-year-allocations': [],
};

export function isPlanImportDataSetId(value: string): value is PlanImportDataSetId {
  return Object.prototype.hasOwnProperty.call(PLAN_IMPORT_DATA_SETS, value);
}

/**
 * The declared field list for one data set: app-owned columns followed by the
 * owner-added columns, validated and flagged with their origin.
 *
 * `ownerColumns` defaults to the committed headless list. The server passes the
 * live custom-field registry mapped by `planFieldsFromRegistry`, so the admin
 * screen is the runtime source of truth for owner columns.
 */
export function planImportFieldList(
  dataSet: PlanImportDataSetId,
  ownerColumns: readonly ImportField[] = PLAN_OWNER_COLUMNS[dataSet],
): DeclaredImportField[] {
  const definition = PLAN_IMPORT_DATA_SETS[dataSet];
  if (!definition) throw new PlanFieldListError(`Unknown plan import data set "${dataSet}".`);

  const fields: DeclaredImportField[] = [
    ...definition.fields.map((field) => ({ ...field, owner: false })),
    ...ownerColumns.map((field) => ({ ...field, owner: true })),
  ];
  validateFieldList(fields);
  return fields;
}

/**
 * Guards the committed owner-columns configuration (and any runtime source added
 * later): a malformed field would otherwise fail deep inside the parser.
 */
function validateFieldList(fields: readonly DeclaredImportField[]): void {
  const names = new Set<string>();
  const labels = new Set<string>();
  for (const field of fields) {
    if (!field.name || !field.name.trim()) {
      throw new PlanFieldListError('Every declared field needs a name.');
    }
    if (!field.label || !field.label.trim()) {
      throw new PlanFieldListError(`Field "${field.name}" needs a column header.`);
    }
    if (!['text', 'number', 'date'].includes(field.type)) {
      throw new PlanFieldListError(
        `Field "${field.name}" has an unknown type "${String(field.type)}".`,
      );
    }
    if (typeof field.required !== 'boolean') {
      throw new PlanFieldListError(`Field "${field.name}" needs a required flag.`);
    }
    if (!field.description || !field.description.trim()) {
      throw new PlanFieldListError(`Field "${field.name}" needs a description.`);
    }
    if (typeof field.example !== 'string' || !field.example.trim()) {
      throw new PlanFieldListError(`Field "${field.name}" needs a non-empty example value.`);
    }
    if (names.has(field.name)) {
      throw new PlanFieldListError(`Duplicate field name "${field.name}".`);
    }
    const labelKey = field.label.trim().toLowerCase();
    if (labels.has(labelKey)) {
      throw new PlanFieldListError(`Duplicate column header "${field.label}".`);
    }
    names.add(field.name);
    labels.add(labelKey);
  }
}

/** The documented reason convention for plan-data import audit entries. */
export function planImportReasonConvention(fiscalYear: number): string {
  if (!Number.isInteger(fiscalYear) || fiscalYear < 2000 || fiscalYear > 2100) {
    throw new PlanFieldListError(
      `Fiscal year must be a four-digit year between 2000 and 2100 (got ${fiscalYear}).`,
    );
  }
  return `Plan data — FY${fiscalYear} import / <reference>`;
}

/** The stored reason for one import record: the documented convention with the reference filled in. */
export function planImportLoadReason(fiscalYear: number, reference: string): string {
  return planImportReasonConvention(fiscalYear).replace('<reference>', reference.trim());
}
