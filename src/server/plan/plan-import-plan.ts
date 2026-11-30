import {
  projectYearAllocations,
  type NewAnnualProgram,
  type NewIjinPrinsipRecord,
  type NewProject,
} from '@/db/schema';
import {
  parseCustomFieldValues,
  type CustomFieldValues,
} from '@/domain/custom-fields';
import {
  allocationCreateSchema,
  ijinPrinsipSaveSchema,
  programCreateSchema,
  projectCreateSchema,
  projectUpdateSchema,
} from '@/domain/inputs';
import {
  PLAN_IMPORT_DATA_SETS,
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

/**
 * Pure planning for the recurring plan-data import (#110).
 *
 * It turns validated parser rows into insert values for the three data sets —
 * annual programs, projects and project year allocations — resolving every code
 * against the existing plan and rejecting duplicates, unknown references and
 * out-of-horizon years with row-level errors. The caller writes only when
 * `errors` is empty, so a failed validation can never write anything: the whole
 * data set is all-or-nothing.
 *
 * It has no database access. The scene query resolves the codes once into a
 * `PlanImportContext`, which keeps the rules unit-testable and lets a dry-run
 * CLI plan a file without a transaction.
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
  /** The origin program's strategic initiative; the allocation must use a program of the same SI. */
  siId: string;
}

/**
 * Everything the planner resolves a file against, loaded in one place by
 * `getPlanImportScene`. Programs are keyed by code across every year of the
 * plan: a code repeats year over year through the continuation link, so the
 * scene keeps the target year's program when it exists (projects and
 * allocations refer to it) and otherwise the most recent earlier year.
 *
 * The code lookup is deliberately live-only (a voided record is not a valid
 * reference), but the unique indexes on annual programs and allocations are not
 * partial: a voided row still owns its key. The `occupied…` sets therefore
 * include voided rows of the target year, so a collision is reported per line
 * instead of failing later as a database constraint violation.
 */
export interface PlanImportContext {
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
}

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
  | { dataSet: 'annual-programs'; programs: PlannedPlanRecord<NewAnnualProgram>[] }
  | {
      dataSet: 'projects';
      projects: PlannedPlanRecord<NewProject>[];
      ijins: PlannedIjin[];
    }
  | {
      dataSet: 'project-year-allocations';
      allocations: PlannedPlanRecord<NewProjectYearAllocation>[];
    };

export interface PlanImportPlanResult {
  /** Present only when `errors` is empty: a partly valid file never plans a load. */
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
  programCode: programCreateSchema.shape.code,
  programName: programCreateSchema.shape.name,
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

function planPrograms(
  rows: readonly ParsedRow[],
  context: PlanImportContext,
  customFields: readonly PlanCustomField[],
): { plan: PlanImportLoadPlan; errors: ParseError[] } {
  const dataSet = 'annual-programs' as const;
  const errors: ParseError[] = [];
  // The unique index is not partial, so a voided program still owns its code.
  const seen = new Set(context.occupiedProgramCodes);
  const programs: PlannedPlanRecord<NewAnnualProgram>[] = [];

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
    const notesResult = formText(
      FORM_TEXT.programNotes,
      text(row, 'notes'),
      row,
      labelFor(dataSet, 'notes'),
      errors,
    );
    const code = codeResult.ok ? codeResult.value : null;
    const name = nameResult.ok ? nameResult.value : null;
    const siCode = text(row, 'siCode');
    let valid = codeResult.ok && nameResult.ok && notesResult.ok;

    if (code !== null && seen.has(code)) {
      pushError(
        errors,
        row,
        labelFor(dataSet, 'code'),
        `Program code ${code} already exists in FY${context.fiscalYear}.`,
      );
      valid = false;
    }

    let siId: string | null = null;
    const initiativeLabel = labelFor(dataSet, 'siCode');
    if (!siCode) {
      pushError(errors, row, initiativeLabel, `${initiativeLabel} is required.`);
      valid = false;
    } else {
      siId = context.initiativeIdByCode.get(siCode) ?? null;
      if (!siId) {
        pushError(
          errors,
          row,
          initiativeLabel,
          `Strategic initiative ${siCode} does not exist in this plan.`,
        );
        valid = false;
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
    if (!valid || !code || !name || !siId || custom === null) continue;

    seen.add(code);
    programs.push({
      line: row.line,
      values: {
        annualPlanId: context.annualPlanId,
        siId,
        code,
        name,
        capexBudget: capexBudget ?? 0,
        opexBudget: opexBudget ?? 0,
        prevProgramId,
        notes: notesResult.ok ? notesResult.value : null,
      },
      customFieldValues: custom,
    });
  }

  return { plan: { dataSet, programs }, errors };
}

function planProjects(
  rows: readonly ParsedRow[],
  context: PlanImportContext,
  customFields: readonly PlanCustomField[],
): { plan: PlanImportLoadPlan; errors: ParseError[] } {
  const dataSet = 'projects' as const;
  const errors: ParseError[] = [];
  const usedCodes = new Set(context.existingProjectCodes);
  const projects: PlannedPlanRecord<NewProject>[] = [];
  const ijins: PlannedIjin[] = [];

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
    const programCode = text(row, 'programCode');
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

    const programLabel = labelFor(dataSet, 'programCode');
    let programId: string | null = null;
    if (!programCode) {
      pushError(errors, row, programLabel, `${programLabel} is required.`);
      valid = false;
    } else if (!context.targetProgramCodes.has(programCode)) {
      pushError(
        errors,
        row,
        programLabel,
        `Annual program ${programCode} does not exist in FY${context.fiscalYear}.`,
      );
      valid = false;
    } else {
      programId = context.programsByCode.get(programCode)?.id ?? null;
      if (!programId) {
        pushError(
          errors,
          row,
          programLabel,
          `Annual program ${programCode} does not exist in FY${context.fiscalYear}.`,
        );
        valid = false;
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
      !programId ||
      startYear === null ||
      endYear === null ||
      custom === null
    ) {
      continue;
    }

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

  return { plan: { dataSet, projects, ijins }, errors };
}

function planAllocations(
  rows: readonly ParsedRow[],
  context: PlanImportContext,
  customFields: readonly PlanCustomField[],
): { plan: PlanImportLoadPlan; errors: ParseError[] } {
  const dataSet = 'project-year-allocations' as const;
  const errors: ParseError[] = [];
  // The unique index is not partial, so a voided allocation still owns its key.
  const allocatedProjects = new Set(context.occupiedAllocationProjectCodes);
  const allocations: PlannedPlanRecord<NewProjectYearAllocation>[] = [];

  for (const row of rows) {
    const projectCode = text(row, 'projectCode');
    const programCode = text(row, 'programCode');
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

    const programLabel = labelFor(dataSet, 'programCode');
    const program = programCode ? context.programsByCode.get(programCode) : undefined;
    if (!programCode) {
      pushError(errors, row, programLabel, `${programLabel} is required.`);
      valid = false;
    } else if (!context.targetProgramCodes.has(programCode) || !program) {
      pushError(
        errors,
        row,
        programLabel,
        `Annual program ${programCode} does not exist in FY${context.fiscalYear}.`,
      );
      valid = false;
    } else if (project && program.siId !== project.siId) {
      pushError(
        errors,
        row,
        programLabel,
        `Annual program ${programCode} belongs to a different strategic initiative than project ${projectCode}.`,
      );
      valid = false;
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

    allocatedProjects.add(projectCode);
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

  return { plan: { dataSet, allocations }, errors };
}

/**
 * Plans one validated data set. Every bad row is reported with its physical line
 * and declared header; a single error withholds the whole plan, so the caller
 * cannot write a partial file even by mistake.
 */
export function planPlanImport(
  dataSet: PlanImportDataSetId,
  rows: readonly ParsedRow[],
  context: PlanImportContext,
  customFields: readonly PlanCustomField[] = [],
): PlanImportPlanResult {
  const planned =
    dataSet === 'annual-programs'
      ? planPrograms(rows, context, customFields)
      : dataSet === 'projects'
        ? planProjects(rows, context, customFields)
        : planAllocations(rows, context, customFields);

  if (planned.errors.length > 0) return { errors: planned.errors };
  return { plan: planned.plan, errors: [] };
}
