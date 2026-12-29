/**
 * The declared plan-data import schema (#110, #129, the import decision).
 *
 * This module is the single source of truth for the plan-data import templates
 * and parser: the CSV/XLSX headers, the type of every column, which columns are
 * required, the description shown to the owner, and the example row.
 *
 * A draft annual plan is built through four data sets: **annual programs**,
 * then **projects**, then **project year allocations** in dependency order,
 * plus parentless **recurring ops** (the user guide's cycle: import the data
 * sets, close the previous year, then activate the target year). Each data set depends on the one before it, so a
 * file can refer to a code created by an earlier import.
 *
 * One data set is plan-scoped: **strategic initiatives** belong to the draft
 * strategic plan itself and are imported before the annual plan exists (#129).
 *
 * Unlike the one-time opening load, nothing here is an opening balance: the
 * import **creates** new records for the target year and never updates existing
 * ones, and none of the opening figures (`openingAllocated`, `openingCommitted`,
 * `openingSpent`, program carry-in, allocation carry-in) is a column.
 *
 * The parent is never a data column (#129). Programs, projects and allocations
 * are loaded as a list, and the wizard's third step wires each row to its
 * parent — a strategic initiative, the originating annual program, or the
 * program the allocation derives from. A file may carry an optional free-text
 * hint column that only pre-selects that dropdown; it is never validated.
 *
 * Owner-added columns are declared in `PLAN_OWNER_COLUMNS` below — committed to
 * the repo and reviewed like configuration. That committed list is what the
 * headless parser/template tooling uses; the server template and load read the
 * live custom-field registry instead (see `src/server/plan/plan-import-fields.ts`),
 * so an administrator-added field is importable without a deployment. Both
 * sources are typed and validated exactly like app-owned columns and never
 * participate in money, remaining or flags (G1/G2/G5/G6).
 */

import { RECURRING_OPS_FIELDS } from '../import/recurring-ops-fields.ts';
import type { DeclaredImportField, ImportField } from '../import/types.ts';

export type PlanImportScope = 'strategic-plan' | 'annual-plan';

export type PlanImportDataSetId =
  | 'strategic-initiatives'
  | 'annual-programs'
  | 'projects'
  | 'project-year-allocations'
  | 'recurring-ops';

/** The annual-plan data sets; the strategic plan's initiative list is the exception. */
export type PlanAnnualImportDataSetId = Exclude<PlanImportDataSetId, 'strategic-initiatives'>;

/**
 * How a row of the data set reaches its parent record.
 *
 * `none` — the row has no parent above it (a strategic initiative belongs to
 * the plan itself). `strategic-initiative` — an annual program picks its SI.
 * `annual-program` — a project picks its originating annual program.
 * `derived-annual-program` — an allocation's parent is derived from the
 * project's originating program, so the wizard shows it read-only.
 */
export type PlanImportParentKind =
  | 'none'
  | 'strategic-initiative'
  | 'annual-program'
  | 'derived-annual-program';

export interface PlanImportDataSet {
  id: PlanImportDataSetId;
  title: string;
  description: string;
  /** Which plan the data set is scoped to. */
  scope: PlanImportScope;
  /** How the wizard wires each created row to its parent. */
  parent: PlanImportParentKind;
  /** App-owned columns only; `planImportFieldList` merges the owner columns in. */
  fields: readonly ImportField[];
}

export class PlanFieldListError extends Error {}

const TEXT = 'text' as const;
const NUMBER = 'number' as const;
const DATE = 'date' as const;

const STRATEGIC_INITIATIVE_FIELDS: readonly ImportField[] = [
  {
    name: 'code',
    label: 'Code',
    type: TEXT,
    required: true,
    description: 'Unique initiative code within the draft strategic plan.',
    example: 'SI-01',
  },
  {
    name: 'name',
    label: 'Name',
    type: TEXT,
    required: true,
    description: 'Initiative name.',
    example: 'Digital service platform',
  },
  {
    name: 'owner',
    label: 'Owner',
    type: TEXT,
    required: false,
    description: 'Accountable person or role.',
    example: 'Chief Information Officer',
  },
  {
    name: 'objective',
    label: 'Objective',
    type: TEXT,
    required: false,
    description: 'Short objective of the initiative.',
    example: 'Consolidate citizen-facing services on one platform.',
  },
  {
    name: 'envelopeCapex',
    label: 'Capex envelope',
    type: NUMBER,
    required: true,
    description:
      'Five-year capex budget ceiling of the initiative, in the smallest currency unit. Capex and opex never share headroom.',
    example: '9500000000',
  },
  {
    name: 'envelopeOpex',
    label: 'Opex envelope',
    type: NUMBER,
    required: true,
    description: 'Five-year opex budget ceiling of the initiative, in the smallest currency unit.',
    example: '3000000000',
  },
  {
    name: 'notes',
    label: 'Notes',
    type: TEXT,
    required: false,
    description: 'Free notes for the initiative.',
    example: 'Signed off with the prior-year close.',
  },
];

const ANNUAL_PROGRAM_FIELDS: readonly ImportField[] = [
  {
    name: 'code',
    label: 'Code',
    type: TEXT,
    required: true,
    description:
      'Unique program code within the target annual plan; the allocation data set refers to the program through the project.',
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
    name: 'owner',
    label: 'Owner',
    type: TEXT,
    required: false,
    description: 'Accountable owner or division label.',
    example: 'Head of IT',
  },
  {
    name: 'intendedSiCode',
    label: 'Intended strategic initiative code',
    type: TEXT,
    required: false,
    description:
      'Optional hint used only to pre-select the strategic initiative dropdown in the wizard’s third step; never validated.',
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
    label: 'Capex budget',
    type: NUMBER,
    required: true,
    description: 'Capex budget of the program for the target year, in the smallest currency unit.',
    example: '1500000000',
  },
  {
    name: 'opexBudget',
    label: 'Opex budget',
    type: NUMBER,
    required: true,
    description: 'Opex budget of the program for the target year, in the smallest currency unit.',
    example: '400000000',
  },
  {
    name: 'notes',
    label: 'Notes',
    type: TEXT,
    required: false,
    description: 'Free notes for the program.',
    example: 'Imported with the plan draft.',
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
    label: 'Full-life allocated budget',
    type: NUMBER,
    required: true,
    description: 'Budget allocated to the project over its whole life, in the smallest currency unit.',
    example: '1500000000',
  },
  {
    name: 'submittedPrice',
    label: 'Submitted price',
    type: NUMBER,
    required: false,
    description: 'Highest vendor price submitted for the project.',
    example: '1450000000',
  },
  {
    name: 'finalDealPrice',
    label: 'Final deal price',
    type: NUMBER,
    required: false,
    description: 'Negotiated contract value of the project (whole life).',
    example: '1420000000',
  },
  {
    name: 'intendedProgramCode',
    label: 'Intended program code',
    type: TEXT,
    required: false,
    description:
      'Optional hint used only to pre-select the originating annual program dropdown in the wizard’s third step; never validated.',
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
    label: 'Ijin prinsip approved amount',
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
    name: 'allocationCapex',
    label: 'Capex allocation',
    type: NUMBER,
    required: true,
    description: 'Capex allocated to the project for the target year, in the smallest currency unit.',
    example: '300000000',
  },
  {
    name: 'allocationOpex',
    label: 'Opex allocation',
    type: NUMBER,
    required: true,
    description: 'Opex allocated to the project for the target year, in the smallest currency unit.',
    example: '120000000',
  },
  {
    name: 'notes',
    label: 'Notes',
    type: TEXT,
    required: false,
    description: 'Free notes for the allocation. Carry-in is not a column: the ledger delivers it.',
    example: 'Initial allocation for the year.',
  },
];

/** The annual-plan data sets in dependency order: programs → projects → allocations. */
export const PLAN_IMPORT_DATA_SET_ORDER: readonly PlanAnnualImportDataSetId[] = [
  'annual-programs',
  'projects',
  'project-year-allocations',
  'recurring-ops',
];

export const PLAN_IMPORT_DATA_SETS: Record<PlanImportDataSetId, PlanImportDataSet> = {
  'strategic-initiatives': {
    id: 'strategic-initiatives',
    title: 'Strategic initiatives',
    description:
      'The draft strategic plan’s initiatives with their owner, objective and capex/opex five-year envelope. The list only: each annual program is wired to its initiative in the wizard’s third step.',
    scope: 'strategic-plan',
    parent: 'none',
    fields: STRATEGIC_INITIATIVE_FIELDS,
  },
  'annual-programs': {
    id: 'annual-programs',
    title: 'Annual programs',
    description:
      'Annual programs for the target fiscal year with their owner, continuation link and capex/opex budgets. The list only: each program is wired to its strategic initiative in the wizard’s third step.',
    scope: 'annual-plan',
    parent: 'strategic-initiative',
    fields: ANNUAL_PROGRAM_FIELDS,
  },
  projects: {
    id: 'projects',
    title: 'Projects',
    description:
      'New projects with their full-life figures and ijin prinsip record. The list only: each project is wired to its originating annual program in the wizard’s third step.',
    scope: 'annual-plan',
    parent: 'annual-program',
    fields: PROJECT_FIELDS,
  },
  'project-year-allocations': {
    id: 'project-year-allocations',
    title: 'Project year allocations',
    description:
      "Project year allocations for the target fiscal year. The annual program is derived from the project's originating program, so the file carries no program column.",
    scope: 'annual-plan',
    parent: 'derived-annual-program',
    fields: PROJECT_YEAR_ALLOCATION_FIELDS,
  },
  'recurring-ops': {
    id: 'recurring-ops',
    title: 'Recurring ops',
    description:
      'Opex-only annual budget items for the target fiscal year: code, name, category, owner, opex budget and carry-in. No parent is wired.',
    scope: 'annual-plan',
    parent: 'none',
    fields: RECURRING_OPS_FIELDS,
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
  'strategic-initiatives': [],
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
  'recurring-ops': [],
};

/**
 * The column-style label of each parent choice, used by the wizard's wiring
 * table and by the planner's wiring errors. A file never carries these columns.
 */
export const PLAN_IMPORT_PARENT_LABELS: Record<PlanImportParentKind, string> = {
  none: '',
  'strategic-initiative': 'Strategic initiative',
  'annual-program': 'Originating annual program',
  'derived-annual-program': 'Annual program',
};

export function isPlanImportDataSetId(value: string): value is PlanImportDataSetId {
  return Object.prototype.hasOwnProperty.call(PLAN_IMPORT_DATA_SETS, value);
}

export function isPlanAnnualImportDataSetId(value: string): value is PlanAnnualImportDataSetId {
  return isPlanImportDataSetId(value) && PLAN_IMPORT_DATA_SETS[value].scope === 'annual-plan';
}

/** The plan a data set is scoped to; the data set itself is the discriminator. */
export function planImportScopeFor(dataSet: PlanImportDataSetId): PlanImportScope {
  return PLAN_IMPORT_DATA_SETS[dataSet].scope;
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
