import {
  projectYearAllocations,
  recurringOpsItems,
  type NewAnnualProgram,
  type NewIjinPrinsipRecord,
  type NewProject,
  type NewStrategicInitiative,
} from '@/db/schema';
import {
  parseCustomFieldValues,
  type CustomFieldValues,
} from '@/domain/custom-fields';
import {
  allocationCreateSchema,
  ijinPrinsipSaveSchema,
  initiativeCreateSchema,
  programCreateSchema,
  projectCreateSchema,
  projectUpdateSchema,
  recurringOpsCreateSchema,
} from '@/domain/inputs';
import {
  PLAN_IMPORT_DATA_SETS,
  PLAN_IMPORT_PARENT_LABELS,
  type PlanImportDataSetId,
} from '@/lib/plan-import/field-list';
import type { ParseError, ParsedRow } from '@/lib/plan-import/parse';
import { validateProjectYears } from '@/domain/plan';
import type { PlanCustomField } from './plan-import-fields';

/**
 * The insert shape of a project year allocation. The schema exports the select
 * type but not the insert alias, and the migration is frozen (#110 adds no
 * column), so the alias is derived here rather than editing the schema.
 */
type NewProjectYearAllocation = typeof projectYearAllocations.$inferInsert;
type NewRecurringOpsItem = typeof recurringOpsItems.$inferInsert;

/**
 * Pure planning for the recurring plan-data import (#110, #129).
 *
 * It turns validated parser rows into insert values for the four data sets —
 * strategic initiatives, annual programs, projects and project year
 * allocations — rejecting duplicates, unknown references and out-of-horizon
 * years with row-level errors. The caller writes only when `errors` is empty, so
 * a failed validation can never write anything: the whole data set is
 * all-or-nothing.
 *
 * The parent is never read from the file (#129): a load passes the wizard's
 * wiring map (physical line → parent record id) as `options.load`, and the
 * planner re-validates every id against the context. A dry run (`load` absent)
 * validates everything that does not need a parent yet and returns the rows the
 * wizard will wire; a project year allocation derives its parent from the
 * project's own originating program in both modes.
 *
 * It has no database access. The scene queries resolve the codes once into a
 * context, which keeps the rules unit-testable and lets a dry-run CLI plan a
 * file without a transaction.
 */

/** A program of the strategic plan, across all its annual plans. */
export interface PlanProgramRef {
  id: string;
  code: string;
  fiscalYear: number;
  siId: string;
  annualPlanId: string;
}

/** A project with the strategic initiative of the program it originates from. */
export interface PlanProjectRef {
  id: string;
  code: string;
  startFiscalYear: number;
  endFiscalYear: number;
  originatingProgramId: string;
  /**
   * The fiscal year of the originating program. When it is the target year the
   * project is already wired to a program of this draft, and that program is the
   * allocation's parent even if its SI has several programs in the year.
   */
  originatingProgramFiscalYear?: number;
  /** The origin program's strategic initiative; the allocation must use a program of the same SI. */
  siId: string;
}

/**
 * Everything the annual-plan data sets resolve a file against, loaded in one
 * place by `getPlanImportScene`. Programs are keyed by code across every year of
 * the plan: a code repeats year over year through the continuation link, so the
 * scene keeps the target year's program when it exists (projects and
 * allocations refer to it) and otherwise the most recent earlier year.
 *
 * The code lookup is deliberately live-only (a voided record is not a valid
 * reference), but the unique indexes on annual programs and allocations are not
 * partial: a voided row still owns its key. The `occupied…` sets therefore
 * include voided rows of the target year, so a collision is reported per line
 * instead of failing later as a database constraint violation.
 */
export interface PlanAnnualImportContext {
  scope: 'annual-plan';
  annualPlanId: string;
  fiscalYear: number;
  planStartFiscalYear: number;
  planEndFiscalYear: number;
  initiativeIdByCode: ReadonlyMap<string, string>;
  /** Live (not voided) programs of the plan across every year, keyed by code. */
  programsByCode: ReadonlyMap<string, PlanProgramRef>;
  /** Live (not voided) program codes of the target year. */
  targetProgramCodes: ReadonlySet<string>;
  /** Every program code already recorded in the target year, voided included. */
  occupiedProgramCodes: ReadonlySet<string>;
  /** Every project code of the deployment; projects are never deleted. */
  existingProjectCodes: ReadonlySet<string>;
  projectsByCode: ReadonlyMap<string, PlanProjectRef>;
  /** Every project that already holds an allocation in the target year, voided included. */
  occupiedAllocationProjectCodes: ReadonlySet<string>;
  /** Every recurring ops code in the target year, voided included. */
  occupiedRecurringOpsCodes: ReadonlySet<string>;
  /** Active spend categories by exact name. */
  spendCategoryIdByName: ReadonlyMap<string, string>;
}

/**
 * Everything the strategic-initiatives data set resolves a file against. The
 * parent is the plan itself, so only the codes already taken matter.
 */
export interface PlanStrategicImportContext {
  scope: 'strategic-plan';
  strategicPlanId: string;
  /** Every initiative code of the plan, voided included (the unique index is not partial). */
  occupiedInitiativeCodes: ReadonlySet<string>;
}

export type PlanImportContext = PlanAnnualImportContext | PlanStrategicImportContext;

/** One record the load will create, with its registry values keyed by field id. */
export interface PlannedPlanRecord<T> {
  /** The physical file line the record came from; the load never needs it, the report does. */
  line: number;
  values: T;
  customFieldValues: CustomFieldValues;
}

/** An ijin prinsip record planned by the project data set, linked by project code. */
export interface PlannedIjin {
  line: number;
  projectCode: string;
  ijin: Omit<NewIjinPrinsipRecord, 'projectId'>;
}

export type PlanImportLoadPlan =
  | {
      dataSet: 'strategic-initiatives';
      initiatives: PlannedPlanRecord<NewStrategicInitiative>[];
    }
  | { dataSet: 'annual-programs'; programs: PlannedPlanRecord<NewAnnualProgram>[] }
  | {
      dataSet: 'projects';
      projects: PlannedPlanRecord<NewProject>[];
      ijins: PlannedIjin[];
    }
  | {
      dataSet: 'project-year-allocations';
      allocations: PlannedPlanRecord<NewProjectYearAllocation>[];
    }
  | { dataSet: 'recurring-ops'; recurringOps: PlannedPlanRecord<NewRecurringOpsItem>[] };

/** One parsed row as the wizard's wiring step sees it. */
export interface PlanImportPendingRow {
  line: number;
  /** The record label: the code for a program, project or initiative, the project code for an allocation. */
  code: string;
  name: string | null;
  /** The optional intended-parent hint from the file; never validated. */
  intendedParent: string | null;
  /** The parent the file itself determines (an allocation's program), else null. */
  derivedParent: string | null;
}

/**
 * The load half of a plan: parent ids by physical line, and the lines the user
 * ticked. `selectedLines` defaults to every parsed row.
 */
export interface PlanImportLoadOptions {
  wiring: ReadonlyMap<number, string>;
  selectedLines?: ReadonlySet<number>;
}

export interface PlanImportPlanOptions {
  /**
   * Present for a load. Absent for a dry run, where the parent columns are not
   * required yet and only the file's own rules are validated.
   */
  load?: PlanImportLoadOptions;
}

export interface PlanImportPlanResult {
  /** One summary per parsed row that passed every rule, in file order. */
  rows: PlanImportPendingRow[];
  /** The insert plan; present only for a load with no errors. */
  plan?: PlanImportLoadPlan;
  errors: ParseError[];
}

/**
 * The record form's text rules, reused verbatim (#110, review): a value the
 * import accepts must be a value the record form accepts, so an imported record
 * is editable afterwards. Only the text columns go through the form schemas; the
 * money and year columns stay on the parser's money/year rules (the form schemas
 * expect their typed strings).
 */
const FORM_TEXT = {
  initiativeCode: initiativeCreateSchema.shape.code,
  initiativeName: initiativeCreateSchema.shape.name,
  initiativeOwner: initiativeCreateSchema.shape.owner,
  initiativeObjective: initiativeCreateSchema.shape.objective,
  initiativeNotes: initiativeCreateSchema.shape.notes,
  programCode: programCreateSchema.shape.code,
  programName: programCreateSchema.shape.name,
  programOwner: programCreateSchema.shape.owner,
  programNotes: programCreateSchema.shape.notes,
  projectCode: projectUpdateSchema.shape.code,
  projectName: projectCreateSchema.shape.name,
  projectExternalReference: projectCreateSchema.shape.externalReference,
  projectOwner: projectCreateSchema.shape.owner,
  projectDescription: projectCreateSchema.shape.description,
  ijinDocumentNumber: ijinPrinsipSaveSchema.shape.documentNumber,
  ijinApprover: ijinPrinsipSaveSchema.shape.approver,
  ijinDocumentUrl: ijinPrinsipSaveSchema.shape.documentUrl,
  ijinNotes: ijinPrinsipSaveSchema.shape.notes,
  allocationNotes: allocationCreateSchema.shape.notes,
  recurringOpsCode: recurringOpsCreateSchema.shape.code,
  recurringOpsName: recurringOpsCreateSchema.shape.name,
  recurringOpsOwner: recurringOpsCreateSchema.shape.owner,
  recurringOpsNotes: recurringOpsCreateSchema.shape.notes,
} as const;

/** Enough of a Zod text schema for the planner; the real schemas satisfy it. */
interface FormTextSchema {
  safeParse(value: unknown):
    | { success: true; data: string | null }
    | { success: false; error: { issues: ReadonlyArray<{ message: string }> } };
}

type FormTextResult = { ok: true; value: string | null } | { ok: false };

/** The project form's ijin fields; any filled value means the row carries an ijin record. */
const IJIN_FIELDS = [
  'ijinDocumentNumber',
  'ijinDocumentDate',
  'ijinApprovedAmount',
  'ijinApprover',
  'ijinDocumentUrl',
  'ijinNotes',
] as const;

function text(row: ParsedRow, name: string): string | null {
  const value = row.values[name];
  return typeof value === 'string' ? value : null;
}

function number(row: ParsedRow, name: string): number | null {
  const value = row.values[name];
  return typeof value === 'number' ? value : null;
}

/**
 * The declared header of a column, so a planner error names the same header the
 * parser's own errors do. Falls back to the row key only if the field list and
 * the planner ever disagree, which the field-list test forbids.
 */
function labelFor(dataSet: PlanImportDataSetId, name: string): string {
  const field = PLAN_IMPORT_DATA_SETS[dataSet].fields.find((candidate) => candidate.name === name);
  return field?.label ?? name;
}

function pushError(
  errors: ParseError[],
  row: ParsedRow,
  column: string,
  message: string,
): void {
  errors.push({ line: row.line, column, message });
}

/**
 * Applies the domain's money rule defensively. The parser has already rejected a
 * negative or fractional money cell; the planner still re-checks because it is
 * the last gate before the insert and a dry-run caller may supply rows directly.
 */
function validMoney(
  value: number | null,
  row: ParsedRow,
  column: string,
  errors: ParseError[],
): boolean {
  if (value === null) return true;
  if (!Number.isSafeInteger(value) || value < 0) {
    pushError(errors, row, column, `${column} must be a whole, non-negative number.`);
    return false;
  }
  return true;
}

/**
 * Parses one text cell through the record form's own schema and reports every
 * issue as a row error under the declared column header. A blank cell resolves
 * through the schema (null for an optional column); a blank required column is
 * named as missing. The transformed value is what the load stores, so the stored
 * text is exactly what the form would have saved.
 */
function formText(
  schema: FormTextSchema,
  raw: string | null,
  row: ParsedRow,
  column: string,
  errors: ParseError[],
): FormTextResult {
  if (raw === null || raw.trim() === '') {
    const blank = schema.safeParse(null);
    if (blank.success) return { ok: true, value: blank.data ?? null };
    pushError(errors, row, column, `${column} is required.`);
    return { ok: false };
  }

  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, value: parsed.data ?? null };
  for (const issue of parsed.error.issues) pushError(errors, row, column, issue.message);
  return { ok: false };
}

/**
 * Validates one row's custom-field values against the registry and returns them
 * keyed by field id. The parser keys a registry column by the registry key, but
 * the stored value is keyed by the definition id, so an administrator rename can
 * never change the mapping. A missing required value is a row error naming the
 * column the file shows; the record only loads once the registry's own rules
 * (required, type limits) pass, so an imported record stays editable.
 */
function planCustomFields(
  fields: readonly PlanCustomField[],
  row: ParsedRow,
  errors: ParseError[],
): CustomFieldValues | null {
  if (fields.length === 0) return {};

  const raw: Record<string, string> = {};
  for (const field of fields) {
    const value = row.values[field.column];
    raw[field.definition.id] = value === null || value === undefined ? '' : String(value);
  }

  const parsed = parseCustomFieldValues(
    fields.map((field) => field.definition),
    raw,
  );
  if (parsed.ok) return parsed.values;

  for (const error of parsed.errors) {
    const field = fields.find((candidate) => candidate.definition.id === error.fieldId);
    pushError(errors, row, field?.label ?? 'Custom field', error.message);
  }
  return null;
}

/** Every line of the file, the default selection of a load. */
function allLines(rows: readonly ParsedRow[]): ReadonlySet<number> {
  return new Set(rows.map((row) => row.line));
}

/** The lines this run validates and writes; a dry run covers the whole file. */
function selectedLines(
  rows: readonly ParsedRow[],
  load: PlanImportLoadOptions | undefined,
): ReadonlySet<number> {
  return load?.selectedLines ?? allLines(rows);
}

function invert(codesById: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const inverted = new Map<string, string>();
  for (const [code, id] of codesById) inverted.set(id, code);
  return inverted;
}

function programsById(
  context: PlanAnnualImportContext,
): ReadonlyMap<string, PlanProgramRef> {
  const byId = new Map<string, PlanProgramRef>();
  for (const program of context.programsByCode.values()) byId.set(program.id, program);
  return byId;
}

/** A program is a valid project origin only when it belongs to the target year. */
function isTargetYearProgram(
  program: PlanProgramRef | undefined,
  context: PlanAnnualImportContext,
): program is PlanProgramRef {
  return (
    program !== undefined &&
    program.fiscalYear === context.fiscalYear &&
    program.annualPlanId === context.annualPlanId
  );
}

/**
 * The target-year programs of a project's strategic initiative. An allocation
 * takes the program the project's originating program belongs to; the scene may
 * find zero (the year has no program for that SI) or several (the data is
 * ambiguous), and either way the row cannot be wired.
 */
function candidateAllocationPrograms(
  context: PlanAnnualImportContext,
  project: PlanProjectRef,
): PlanProgramRef[] {
  const targetPrograms = new Map<string, PlanProgramRef>();
  for (const program of context.programsByCode.values()) {
    if (!isTargetYearProgram(program, context)) continue;
    targetPrograms.set(program.id, program);
  }

  // A project imported into this draft is wired to a target-year program; that
  // wiring is the parent, even when the strategic initiative has more than one
  // program in the year (#129). Older projects fall back to the SI lookup.
  if (project.originatingProgramFiscalYear === context.fiscalYear) {
    const own = targetPrograms.get(project.originatingProgramId);
    if (own) return [own];
  }

  return [...targetPrograms.values()]
    .filter((program) => program.siId === project.siId)
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** The parent label the wiring errors name, from the field-list declaration. */
function parentLabel(dataSet: PlanImportDataSetId): string {
  return PLAN_IMPORT_PARENT_LABELS[PLAN_IMPORT_DATA_SETS[dataSet].parent];
}

function planInitiatives(
  rows: readonly ParsedRow[],
  context: PlanStrategicImportContext,
  customFields: readonly PlanCustomField[],
  load: PlanImportLoadOptions | undefined,
): { plan: PlanImportLoadPlan; rows: PlanImportPendingRow[]; errors: ParseError[] } {
  const dataSet = 'strategic-initiatives' as const;
  const errors: ParseError[] = [];
  // The unique index is not partial, so a voided initiative still owns its code.
  const seen = new Set(context.occupiedInitiativeCodes);
  const selected = selectedLines(rows, load);
  const initiatives: PlannedPlanRecord<NewStrategicInitiative>[] = [];
  const pending: PlanImportPendingRow[] = [];

  for (const row of rows) {
    const codeResult = formText(
      FORM_TEXT.initiativeCode,
      text(row, 'code'),
      row,
      labelFor(dataSet, 'code'),
      errors,
    );
    const nameResult = formText(
      FORM_TEXT.initiativeName,
      text(row, 'name'),
      row,
      labelFor(dataSet, 'name'),
      errors,
    );
    const ownerResult = formText(
      FORM_TEXT.initiativeOwner,
      text(row, 'owner'),
      row,
      labelFor(dataSet, 'owner'),
      errors,
    );
    const objectiveResult = formText(
      FORM_TEXT.initiativeObjective,
      text(row, 'objective'),
      row,
      labelFor(dataSet, 'objective'),
      errors,
    );
    const notesResult = formText(
      FORM_TEXT.initiativeNotes,
      text(row, 'notes'),
      row,
      labelFor(dataSet, 'notes'),
      errors,
    );
    const code = codeResult.ok ? codeResult.value : null;
    const name = nameResult.ok ? nameResult.value : null;
    let valid =
      codeResult.ok &&
      nameResult.ok &&
      ownerResult.ok &&
      objectiveResult.ok &&
      notesResult.ok;

    if (code !== null && seen.has(code)) {
      pushError(
        errors,
        row,
        labelFor(dataSet, 'code'),
        `Initiative code ${code} already exists in this plan.`,
      );
      valid = false;
    }

    const envelopeCapex = number(row, 'envelopeCapex');
    const envelopeOpex = number(row, 'envelopeOpex');
    for (const [column, value] of [
      ['envelopeCapex', envelopeCapex],
      ['envelopeOpex', envelopeOpex],
    ] as const) {
      const label = labelFor(dataSet, column);
      if (value === null) {
        pushError(errors, row, label, `${label} is required.`);
        valid = false;
      } else if (!validMoney(value, row, label, errors)) {
        valid = false;
      }
    }

    const custom = planCustomFields(customFields, row, errors);
    if (custom === null) valid = false;
    if (!valid || !code || !name || custom === null) continue;

    seen.add(code);
    pending.push({
      line: row.line,
      code,
      name,
      intendedParent: null,
      derivedParent: null,
    });

    if (!load || !selected.has(row.line)) continue;

    initiatives.push({
      line: row.line,
      values: {
        planId: context.strategicPlanId,
        code,
        name,
        owner: ownerResult.ok ? ownerResult.value : null,
        objective: objectiveResult.ok ? objectiveResult.value : null,
        envelopeCapex: envelopeCapex ?? 0,
        envelopeOpex: envelopeOpex ?? 0,
        notes: notesResult.ok ? notesResult.value : null,
      },
      customFieldValues: custom,
    });
  }

  return { plan: { dataSet, initiatives }, rows: pending, errors };
}

function planPrograms(
  rows: readonly ParsedRow[],
  context: PlanAnnualImportContext,
  customFields: readonly PlanCustomField[],
  load: PlanImportLoadOptions | undefined,
): { plan: PlanImportLoadPlan; rows: PlanImportPendingRow[]; errors: ParseError[] } {
  const dataSet = 'annual-programs' as const;
  const errors: ParseError[] = [];
  // The unique index is not partial, so a voided program still owns its code.
  const seen = new Set(context.occupiedProgramCodes);
  const initiativeCodeById = invert(context.initiativeIdByCode);
  const wiredLabel = parentLabel(dataSet);
  const selected = selectedLines(rows, load);
  const programs: PlannedPlanRecord<NewAnnualProgram>[] = [];
  const pending: PlanImportPendingRow[] = [];

  for (const row of rows) {
    const codeResult = formText(
      FORM_TEXT.programCode,
      text(row, 'code'),
      row,
      labelFor(dataSet, 'code'),
      errors,
    );
    const nameResult = formText(
      FORM_TEXT.programName,
      text(row, 'name'),
      row,
      labelFor(dataSet, 'name'),
      errors,
    );
    const ownerResult = formText(
      FORM_TEXT.programOwner,
      text(row, 'owner'),
      row,
      labelFor(dataSet, 'owner'),
      errors,
    );
    const notesResult = formText(
      FORM_TEXT.programNotes,
      text(row, 'notes'),
      row,
      labelFor(dataSet, 'notes'),
      errors,
    );
    const code = codeResult.ok ? codeResult.value : null;
    const name = nameResult.ok ? nameResult.value : null;
    let valid = codeResult.ok && nameResult.ok && ownerResult.ok && notesResult.ok;

    if (code !== null && seen.has(code)) {
      pushError(
        errors,
        row,
        labelFor(dataSet, 'code'),
        `Program code ${code} already exists in FY${context.fiscalYear}.`,
      );
      valid = false;
    }

    // The parent is chosen in the wizard, never read from the file (#129).
    let siId: string | null = null;
    if (load && selected.has(row.line)) {
      const parentId = load.wiring.get(row.line);
      if (!parentId) {
        pushError(
          errors,
          row,
          wiredLabel,
          `${wiredLabel} is required. Choose it in the wiring step.`,
        );
        valid = false;
      } else if (!initiativeCodeById.has(parentId)) {
        pushError(
          errors,
          row,
          wiredLabel,
          'The selected strategic initiative does not exist in this plan.',
        );
        valid = false;
      } else {
        siId = parentId;
      }
    }

    let prevProgramId: string | null = null;
    const continuationCode = text(row, 'continuationProgramCode');
    if (continuationCode) {
      const continuationLabel = labelFor(dataSet, 'continuationProgramCode');
      const previous = context.programsByCode.get(continuationCode);
      if (!previous) {
        pushError(
          errors,
          row,
          continuationLabel,
          `Continuation program ${continuationCode} does not exist in this plan.`,
        );
        valid = false;
      } else {
        if (siId && previous.siId !== siId) {
          pushError(
            errors,
            row,
            continuationLabel,
            `Continuation program ${continuationCode} belongs to a different strategic initiative.`,
          );
          valid = false;
        }
        // The link always points one year back. The target year's program is the
        // row being created, so it can never be its own predecessor.
        if (
          previous.annualPlanId === context.annualPlanId ||
          previous.fiscalYear >= context.fiscalYear
        ) {
          pushError(
            errors,
            row,
            continuationLabel,
            `Continuation program ${continuationCode} must be from an earlier fiscal year.`,
          );
          valid = false;
        } else {
          prevProgramId = previous.id;
        }
      }
    }

    const capexBudget = number(row, 'capexBudget');
    const opexBudget = number(row, 'opexBudget');
    if (!validMoney(capexBudget, row, labelFor(dataSet, 'capexBudget'), errors)) valid = false;
    if (!validMoney(opexBudget, row, labelFor(dataSet, 'opexBudget'), errors)) valid = false;

    const custom = planCustomFields(customFields, row, errors);
    if (custom === null) valid = false;
    if (!valid || !code || !name || custom === null) continue;

    seen.add(code);
    pending.push({
      line: row.line,
      code,
      name,
      intendedParent: text(row, 'intendedSiCode'),
      derivedParent: null,
    });

    if (!load || !selected.has(row.line) || !siId) continue;

    programs.push({
      line: row.line,
      values: {
        annualPlanId: context.annualPlanId,
        siId,
        code,
        name,
        owner: ownerResult.ok ? ownerResult.value : null,
        capexBudget: capexBudget ?? 0,
        opexBudget: opexBudget ?? 0,
        prevProgramId,
        notes: notesResult.ok ? notesResult.value : null,
      },
      customFieldValues: custom,
    });
  }

  return { plan: { dataSet, programs }, rows: pending, errors };
}

function planProjects(
  rows: readonly ParsedRow[],
  context: PlanAnnualImportContext,
  customFields: readonly PlanCustomField[],
  load: PlanImportLoadOptions | undefined,
): { plan: PlanImportLoadPlan; rows: PlanImportPendingRow[]; errors: ParseError[] } {
  const dataSet = 'projects' as const;
  const errors: ParseError[] = [];
  const usedCodes = new Set(context.existingProjectCodes);
  const byId = programsById(context);
  const wiredLabel = parentLabel(dataSet);
  const selected = selectedLines(rows, load);
  const projects: PlannedPlanRecord<NewProject>[] = [];
  const ijins: PlannedIjin[] = [];
  const pending: PlanImportPendingRow[] = [];

  for (const row of rows) {
    const codeResult = formText(
      FORM_TEXT.projectCode,
      text(row, 'code'),
      row,
      labelFor(dataSet, 'code'),
      errors,
    );
    const nameResult = formText(
      FORM_TEXT.projectName,
      text(row, 'name'),
      row,
      labelFor(dataSet, 'name'),
      errors,
    );
    const externalReferenceResult = formText(
      FORM_TEXT.projectExternalReference,
      text(row, 'externalReference'),
      row,
      labelFor(dataSet, 'externalReference'),
      errors,
    );
    const ownerResult = formText(
      FORM_TEXT.projectOwner,
      text(row, 'owner'),
      row,
      labelFor(dataSet, 'owner'),
      errors,
    );
    const descriptionResult = formText(
      FORM_TEXT.projectDescription,
      text(row, 'description'),
      row,
      labelFor(dataSet, 'description'),
      errors,
    );
    const name = nameResult.ok ? nameResult.value : null;
    let valid =
      codeResult.ok &&
      nameResult.ok &&
      externalReferenceResult.ok &&
      ownerResult.ok &&
      descriptionResult.ok;

    let code: string | null = null;
    if (codeResult.ok && codeResult.value !== null) {
      if (usedCodes.has(codeResult.value)) {
        pushError(
          errors,
          row,
          labelFor(dataSet, 'code'),
          `Project code ${codeResult.value} already exists.`,
        );
        valid = false;
      } else {
        code = codeResult.value;
        usedCodes.add(code);
      }
    }

    // The parent is chosen in the wizard, never read from the file (#129).
    let programId: string | null = null;
    if (load && selected.has(row.line)) {
      const parentId = load.wiring.get(row.line);
      const program = parentId ? byId.get(parentId) : undefined;
      if (!parentId) {
        pushError(
          errors,
          row,
          wiredLabel,
          `${wiredLabel} is required. Choose it in the wiring step.`,
        );
        valid = false;
      } else if (!isTargetYearProgram(program, context)) {
        pushError(
          errors,
          row,
          wiredLabel,
          `The selected annual program does not exist in FY${context.fiscalYear}.`,
        );
        valid = false;
      } else {
        programId = program.id;
      }
    }

    const startYear = number(row, 'startFiscalYear');
    const endYear = number(row, 'endFiscalYear');
    const startLabel = labelFor(dataSet, 'startFiscalYear');
    if (startYear === null) {
      pushError(errors, row, startLabel, `${startLabel} is required.`);
      valid = false;
    } else if (endYear === null) {
      pushError(errors, row, startLabel, `${labelFor(dataSet, 'endFiscalYear')} is required.`);
      valid = false;
    } else {
      const yearsError = validateProjectYears({
        startFiscalYear: startYear,
        endFiscalYear: endYear,
        horizon: {
          startFiscalYear: context.planStartFiscalYear,
          endFiscalYear: context.planEndFiscalYear,
        },
      });
      if (yearsError !== null) {
        pushError(errors, row, startLabel, yearsError);
        valid = false;
      } else if (
        context.fiscalYear < startYear ||
        context.fiscalYear > endYear
      ) {
        // The project form requires the originating program's fiscal year to be
        // inside the project's life; the import's origin is the target year.
        pushError(
          errors,
          row,
          startLabel,
          `The project must be active in FY${context.fiscalYear} because its originating program is in that year.`,
        );
        valid = false;
      }
    }

    const allocatedBudgetFullLife = number(row, 'allocatedBudgetFullLife');
    const submittedPrice = number(row, 'submittedPrice');
    const finalDealPrice = number(row, 'finalDealPrice');
    if (!validMoney(allocatedBudgetFullLife, row, labelFor(dataSet, 'allocatedBudgetFullLife'), errors)) {
      valid = false;
    }
    if (!validMoney(submittedPrice, row, labelFor(dataSet, 'submittedPrice'), errors)) valid = false;
    if (!validMoney(finalDealPrice, row, labelFor(dataSet, 'finalDealPrice'), errors)) valid = false;

    const hasIjin = IJIN_FIELDS.some((field) => row.values[field] != null);
    let ijin: Omit<NewIjinPrinsipRecord, 'projectId'> | null = null;
    if (hasIjin) {
      const documentNumberResult = formText(
        FORM_TEXT.ijinDocumentNumber,
        text(row, 'ijinDocumentNumber'),
        row,
        labelFor(dataSet, 'ijinDocumentNumber'),
        errors,
      );
      const approverResult = formText(
        FORM_TEXT.ijinApprover,
        text(row, 'ijinApprover'),
        row,
        labelFor(dataSet, 'ijinApprover'),
        errors,
      );
      const documentUrlResult = formText(
        FORM_TEXT.ijinDocumentUrl,
        text(row, 'ijinDocumentUrl'),
        row,
        labelFor(dataSet, 'ijinDocumentUrl'),
        errors,
      );
      const ijinNotesResult = formText(
        FORM_TEXT.ijinNotes,
        text(row, 'ijinNotes'),
        row,
        labelFor(dataSet, 'ijinNotes'),
        errors,
      );
      if (
        !documentNumberResult.ok ||
        !approverResult.ok ||
        !documentUrlResult.ok ||
        !ijinNotesResult.ok
      ) {
        valid = false;
      }

      const approvedAmount = number(row, 'ijinApprovedAmount');
      const approvedLabel = labelFor(dataSet, 'ijinApprovedAmount');
      if (approvedAmount === null) {
        pushError(
          errors,
          row,
          approvedLabel,
          `${approvedLabel} is required when any ijin prinsip field is filled.`,
        );
        valid = false;
      } else if (!validMoney(approvedAmount, row, approvedLabel, errors)) {
        valid = false;
      } else if (
        documentNumberResult.ok &&
        approverResult.ok &&
        documentUrlResult.ok &&
        ijinNotesResult.ok
      ) {
        ijin = {
          documentNumber: documentNumberResult.value,
          documentDate: text(row, 'ijinDocumentDate'),
          approvedAmount,
          approver: approverResult.value,
          documentUrl: documentUrlResult.value,
          notes: ijinNotesResult.value,
        };
      }
    }

    const custom = planCustomFields(customFields, row, errors);
    if (custom === null) valid = false;
    if (
      !valid ||
      !code ||
      !name ||
      startYear === null ||
      endYear === null ||
      custom === null
    ) {
      continue;
    }

    pending.push({
      line: row.line,
      code,
      name,
      intendedParent: text(row, 'intendedProgramCode'),
      derivedParent: null,
    });

    if (!load || !selected.has(row.line) || !programId) continue;

    projects.push({
      line: row.line,
      values: {
        originatingProgramId: programId,
        code,
        externalReference: externalReferenceResult.ok ? externalReferenceResult.value : null,
        name,
        description: descriptionResult.ok ? descriptionResult.value : null,
        owner: ownerResult.ok ? ownerResult.value : null,
        startFiscalYear: startYear,
        endFiscalYear: endYear,
        allocatedBudgetFullLife: allocatedBudgetFullLife ?? 0,
        submittedPrice,
        finalDealPrice,
      },
      customFieldValues: custom,
    });

    if (ijin) {
      ijins.push({ line: row.line, projectCode: code, ijin });
    }
  }

  return { plan: { dataSet, projects, ijins }, rows: pending, errors };
}

function planAllocations(
  rows: readonly ParsedRow[],
  context: PlanAnnualImportContext,
  customFields: readonly PlanCustomField[],
  load: PlanImportLoadOptions | undefined,
): { plan: PlanImportLoadPlan; rows: PlanImportPendingRow[]; errors: ParseError[] } {
  const dataSet = 'project-year-allocations' as const;
  const errors: ParseError[] = [];
  // The unique index is not partial, so a voided allocation still owns its key.
  const allocatedProjects = new Set(context.occupiedAllocationProjectCodes);
  const allocationLabel = parentLabel(dataSet);
  const selected = selectedLines(rows, load);
  const allocations: PlannedPlanRecord<NewProjectYearAllocation>[] = [];
  const pending: PlanImportPendingRow[] = [];

  for (const row of rows) {
    const projectCode = text(row, 'projectCode');
    const notesResult = formText(
      FORM_TEXT.allocationNotes,
      text(row, 'notes'),
      row,
      labelFor(dataSet, 'notes'),
      errors,
    );
    let valid = notesResult.ok;

    const project = projectCode ? context.projectsByCode.get(projectCode) : undefined;
    const projectLabel = labelFor(dataSet, 'projectCode');
    if (!projectCode) {
      pushError(errors, row, projectLabel, `${projectLabel} is required.`);
      valid = false;
    } else if (!project) {
      pushError(errors, row, projectLabel, `Project ${projectCode} does not exist.`);
      valid = false;
    } else {
      if (
        context.fiscalYear < project.startFiscalYear ||
        context.fiscalYear > project.endFiscalYear
      ) {
        pushError(
          errors,
          row,
          projectLabel,
          `Project ${projectCode} is not active in FY${context.fiscalYear} (FY${project.startFiscalYear}–FY${project.endFiscalYear}).`,
        );
        valid = false;
      }
      if (allocatedProjects.has(projectCode)) {
        pushError(
          errors,
          row,
          projectLabel,
          `Project ${projectCode} already has an allocation in FY${context.fiscalYear}.`,
        );
        valid = false;
      }
    }

    // The parent is derived, never typed (#129): the allocation belongs to the
    // target-year program sharing the project's originating strategic initiative.
    let program: PlanProgramRef | null = null;
    if (project) {
      const candidates = candidateAllocationPrograms(context, project);
      if (candidates.length === 0) {
        pushError(
          errors,
          row,
          allocationLabel,
          `Project ${project.code} has no FY${context.fiscalYear} annual program for its strategic initiative.`,
        );
        valid = false;
      } else if (candidates.length > 1) {
        pushError(
          errors,
          row,
          allocationLabel,
          `Project ${project.code} matches more than one FY${context.fiscalYear} annual program for its strategic initiative (${candidates
            .map((candidate) => candidate.code)
            .join(', ')}).`,
        );
        valid = false;
      } else {
        program = candidates[0] ?? null;
      }
    }

    const allocationCapex = number(row, 'allocationCapex');
    const allocationOpex = number(row, 'allocationOpex');
    if (!validMoney(allocationCapex, row, labelFor(dataSet, 'allocationCapex'), errors)) {
      valid = false;
    }
    if (!validMoney(allocationOpex, row, labelFor(dataSet, 'allocationOpex'), errors)) {
      valid = false;
    }

    const custom = planCustomFields(customFields, row, errors);
    if (custom === null) valid = false;
    if (!valid || !projectCode || !project || !program || custom === null) continue;

    if (projectCode) allocatedProjects.add(projectCode);
    pending.push({
      line: row.line,
      code: projectCode,
      name: null,
      intendedParent: null,
      derivedParent: program.code,
    });

    if (!load || !selected.has(row.line)) continue;

    allocations.push({
      line: row.line,
      values: {
        projectId: project.id,
        annualPlanId: context.annualPlanId,
        annualProgramId: program.id,
        allocationCapex: allocationCapex ?? 0,
        allocationOpex: allocationOpex ?? 0,
        notes: notesResult.ok ? notesResult.value : null,
      },
      customFieldValues: custom,
    });
  }

  return { plan: { dataSet, allocations }, rows: pending, errors };
}

function planRecurringOps(
  rows: readonly ParsedRow[],
  context: PlanAnnualImportContext,
  customFields: readonly PlanCustomField[],
  load: PlanImportLoadOptions | undefined,
): { plan: PlanImportLoadPlan; rows: PlanImportPendingRow[]; errors: ParseError[] } {
  const dataSet = 'recurring-ops' as const;
  const errors: ParseError[] = [];
  // The unique index is not partial, so a voided item still owns its code.
  const seen = new Set(context.occupiedRecurringOpsCodes);
  const selected = selectedLines(rows, load);
  const recurringOps: PlannedPlanRecord<NewRecurringOpsItem>[] = [];
  const pending: PlanImportPendingRow[] = [];

  for (const row of rows) {
    const codeResult = formText(
      FORM_TEXT.recurringOpsCode,
      text(row, 'code'),
      row,
      labelFor(dataSet, 'code'),
      errors,
    );
    const nameResult = formText(
      FORM_TEXT.recurringOpsName,
      text(row, 'name'),
      row,
      labelFor(dataSet, 'name'),
      errors,
    );
    const ownerResult = formText(
      FORM_TEXT.recurringOpsOwner,
      text(row, 'owner'),
      row,
      labelFor(dataSet, 'owner'),
      errors,
    );
    const notesResult = formText(
      FORM_TEXT.recurringOpsNotes,
      text(row, 'notes'),
      row,
      labelFor(dataSet, 'notes'),
      errors,
    );
    const code = codeResult.ok ? codeResult.value : null;
    const name = nameResult.ok ? nameResult.value : null;
    let valid =
      codeResult.ok && nameResult.ok && ownerResult.ok && notesResult.ok;

    if (code !== null && seen.has(code)) {
      pushError(
        errors,
        row,
        labelFor(dataSet, 'code'),
        `Recurring ops code ${code} already exists in FY${context.fiscalYear}.`,
      );
      valid = false;
    }

    const categoryName = text(row, 'category')?.trim() || null;
    let categoryId: string | null = null;
    if (categoryName !== null) {
      const found = context.spendCategoryIdByName.get(categoryName);
      if (!found) {
        pushError(
          errors,
          row,
          labelFor(dataSet, 'category'),
          `Spend category "${categoryName}" does not exist or is deactivated.`,
        );
        valid = false;
      } else {
        categoryId = found;
      }
    }

    const opexBudget = number(row, 'opexBudget');
    const carryInOpex = number(row, 'carryInOpex');
    const opexLabel = labelFor(dataSet, 'opexBudget');
    if (opexBudget === null) {
      pushError(errors, row, opexLabel, `${opexLabel} is required.`);
      valid = false;
    } else if (!validMoney(opexBudget, row, opexLabel, errors)) {
      valid = false;
    }
    if (carryInOpex !== null && !validMoney(carryInOpex, row, labelFor(dataSet, 'carryInOpex'), errors)) {
      valid = false;
    }

    const custom = planCustomFields(customFields, row, errors);
    if (custom === null) valid = false;
    if (!valid || !code || !name || custom === null) continue;

    seen.add(code);
    pending.push({
      line: row.line,
      code,
      name,
      intendedParent: null,
      derivedParent: null,
    });

    if (!load || !selected.has(row.line)) continue;

    recurringOps.push({
      line: row.line,
      values: {
        annualPlanId: context.annualPlanId,
        code,
        name,
        categoryId,
        owner: ownerResult.ok ? ownerResult.value : null,
        opexBudget: opexBudget ?? 0,
        carryInOpex: carryInOpex ?? 0,
        notes: notesResult.ok ? notesResult.value : null,
      },
      customFieldValues: custom,
    });
  }

  return { plan: { dataSet, recurringOps }, rows: pending, errors };
}

/**
 * Plans one validated data set. Every bad row is reported with its physical line
 * and declared header; a single error withholds the whole plan, so the caller
 * cannot write a partial file even by mistake. `options.load` is what makes the
 * run a load: it supplies the wiring map and the ticked lines.
 */
export function planPlanImport(
  dataSet: PlanImportDataSetId,
  rows: readonly ParsedRow[],
  context: PlanImportContext,
  customFields: readonly PlanCustomField[] = [],
  options: PlanImportPlanOptions = {},
): PlanImportPlanResult {
  if (dataSet === 'strategic-initiatives') {
    if (context.scope !== 'strategic-plan') {
      throw new Error('The strategic-initiatives data set needs a strategic-plan import context.');
    }
    const planned = planInitiatives(rows, context, customFields, options.load);
    return finish(planned, options.load);
  }

  if (context.scope !== 'annual-plan') {
    throw new Error(`The ${dataSet} data set needs an annual-plan import context.`);
  }
  const planned =
    dataSet === 'annual-programs'
      ? planPrograms(rows, context, customFields, options.load)
      : dataSet === 'projects'
        ? planProjects(rows, context, customFields, options.load)
        : dataSet === 'project-year-allocations'
          ? planAllocations(rows, context, customFields, options.load)
          : planRecurringOps(rows, context, customFields, options.load);
  return finish(planned, options.load);
}

function finish(
  planned: { plan: PlanImportLoadPlan; rows: PlanImportPendingRow[]; errors: ParseError[] },
  load: PlanImportLoadOptions | undefined,
): PlanImportPlanResult {
  const result: PlanImportPlanResult = { rows: planned.rows, errors: planned.errors };
  if (load && planned.errors.length === 0) result.plan = planned.plan;
  return result;
}
