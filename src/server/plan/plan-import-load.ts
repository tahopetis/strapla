import { getDb } from '@/db/client';
import {
  annualPrograms,
  ijinPrinsipRecords,
  projectYearAllocations,
  projects,
  recurringOpsItems,
  strategicInitiatives,
  type AnnualProgram,
  type IjinPrinsipRecord,
  type Project,
  type ProjectYearAllocation,
  type RecurringOpsItem,
  type StrategicInitiative,
} from '@/db/schema';
import {
  withCustomFields,
  type CustomFieldDefinition,
  type CustomFieldEntityType,
  type CustomFieldValues,
} from '@/domain/custom-fields';
import { recordAudit } from '@/server/audit';
import {
  saveCustomFieldValues,
  type CustomFieldExecutor,
} from '@/server/custom-fields/data';
import type { PlanCustomField } from './plan-import-fields';
import type { PlanImportLoadPlan } from './plan-import-plan';

/**
 * Writes one planned plan-data import in a single transaction (#110).
 *
 * Every record is created (the import never updates), gets its registry values
 * stored in the same transaction — so a record can never exist without them —
 * and exactly one `create` audit entry carrying the load reason. A project with
 * ijin prinsip values also creates its one ijin record with its own audit entry.
 * Any failure rolls the whole data set back: the caller planned the entire file
 * first, so a partially valid file never reaches this function.
 *
 * The target year's carry-in figures are deliberately absent: the plan import
 * creates programs and allocations, and carry-in comes from the close ledger.
 */

/** The audit snapshot of a created strategic initiative: its own editable fields. */
function initiativeAfter(row: StrategicInitiative): Record<string, unknown> {
  return {
    code: row.code,
    name: row.name,
    owner: row.owner,
    objective: row.objective,
    envelopeCapex: row.envelopeCapex,
    envelopeOpex: row.envelopeOpex,
    notes: row.notes,
  };
}

/** The audit snapshot of a created annual program: its own editable fields. */
function programAfter(row: AnnualProgram): Record<string, unknown> {
  return {
    code: row.code,
    name: row.name,
    owner: row.owner,
    capexBudget: row.capexBudget,
    opexBudget: row.opexBudget,
    prevProgramId: row.prevProgramId,
    notes: row.notes,
  };
}

/** The audit snapshot of a created project: its own editable fields. */
function projectAfter(row: Project): Record<string, unknown> {
  return {
    code: row.code,
    name: row.name,
    externalReference: row.externalReference,
    owner: row.owner,
    description: row.description,
    startFiscalYear: row.startFiscalYear,
    endFiscalYear: row.endFiscalYear,
    allocatedBudgetFullLife: row.allocatedBudgetFullLife,
    submittedPrice: row.submittedPrice,
    finalDealPrice: row.finalDealPrice,
  };
}

/** The audit snapshot of a created ijin prinsip record. */
function ijinAfter(row: IjinPrinsipRecord): Record<string, unknown> {
  return {
    documentNumber: row.documentNumber,
    documentDate: row.documentDate,
    approvedAmount: row.approvedAmount,
    approver: row.approver,
    documentUrl: row.documentUrl,
    notes: row.notes,
  };
}

/** The audit snapshot of a created recurring ops item: its own editable fields. */
function recurringOpsAfter(row: RecurringOpsItem): Record<string, unknown> {
  return {
    code: row.code,
    name: row.name,
    categoryId: row.categoryId,
    owner: row.owner,
    opexBudget: row.opexBudget,
    carryInOpex: row.carryInOpex,
    notes: row.notes,
  };
}

/** The audit snapshot of a created allocation, tying it to both parents. */
function allocationAfter(row: ProjectYearAllocation): Record<string, unknown> {
  return {
    projectId: row.projectId,
    annualPlanId: row.annualPlanId,
    annualProgramId: row.annualProgramId,
    allocationCapex: row.allocationCapex,
    allocationOpex: row.allocationOpex,
    notes: row.notes,
  };
}

/**
 * Stores one imported record's registry values in the load's transaction. The
 * planner already validated them and keyed them by field id; when the entity has
 * no active field nothing is written.
 */
async function storeCustomFieldValues(
  executor: CustomFieldExecutor,
  entityType: CustomFieldEntityType,
  entityId: string,
  fields: readonly CustomFieldDefinition[],
  values: CustomFieldValues,
  userId: string,
): Promise<void> {
  if (fields.length === 0) return;
  await saveCustomFieldValues(executor, { entityType, entityId, fields, values, userId });
}

/**
 * Creates the planned records, their custom-field values and one audit entry per
 * record in one transaction. Returns the number of created records of the data
 * set (the ijin record is part of its project, not counted separately).
 */
export async function writePlanImport(
  plan: PlanImportLoadPlan,
  customFields: readonly PlanCustomField[],
  userId: string,
  reason: string,
): Promise<number> {
  const definitions = customFields.map((entry) => entry.definition);

  return getDb().transaction(async (tx) => {
    let created = 0;

    if (plan.dataSet === 'strategic-initiatives') {
      for (const planned of plan.initiatives) {
        const [row] = await tx
          .insert(strategicInitiatives)
          .values({ ...planned.values, createdBy: userId, updatedBy: userId })
          .returning();
        if (!row) throw new Error('failed to create the strategic initiative');
        await storeCustomFieldValues(
          tx,
          'strategic_initiative',
          row.id,
          definitions,
          planned.customFieldValues,
          userId,
        );
        await recordAudit(tx, {
          actorUserId: userId,
          action: 'create',
          entityType: 'strategic_initiative',
          entityId: row.id,
          after: withCustomFields(initiativeAfter(row), definitions, planned.customFieldValues),
          reason,
        });
        created += 1;
      }
      return created;
    }

    if (plan.dataSet === 'annual-programs') {
      for (const planned of plan.programs) {
        const [row] = await tx
          .insert(annualPrograms)
          .values({ ...planned.values, createdBy: userId, updatedBy: userId })
          .returning();
        if (!row) throw new Error('failed to create the annual program');
        await storeCustomFieldValues(
          tx,
          'annual_program',
          row.id,
          definitions,
          planned.customFieldValues,
          userId,
        );
        await recordAudit(tx, {
          actorUserId: userId,
          action: 'create',
          entityType: 'annual_program',
          entityId: row.id,
          after: withCustomFields(programAfter(row), definitions, planned.customFieldValues),
          reason,
        });
        created += 1;
      }
      return created;
    }

    if (plan.dataSet === 'projects') {
      const ijinByProjectCode = new Map(
        plan.ijins.map((entry) => [entry.projectCode, entry.ijin]),
      );
      for (const planned of plan.projects) {
        const [row] = await tx
          .insert(projects)
          .values({ ...planned.values, createdBy: userId, updatedBy: userId })
          .returning();
        if (!row) throw new Error('failed to create the project');
        await storeCustomFieldValues(
          tx,
          'project',
          row.id,
          definitions,
          planned.customFieldValues,
          userId,
        );
        await recordAudit(tx, {
          actorUserId: userId,
          action: 'create',
          entityType: 'project',
          entityId: row.id,
          after: withCustomFields(projectAfter(row), definitions, planned.customFieldValues),
          reason,
        });

        const ijin = ijinByProjectCode.get(planned.values.code);
        if (ijin) {
          const [ijinRow] = await tx
            .insert(ijinPrinsipRecords)
            .values({ ...ijin, projectId: row.id, createdBy: userId })
            .returning();
          if (!ijinRow) throw new Error('failed to create the ijin prinsip record');
          await recordAudit(tx, {
            actorUserId: userId,
            action: 'create',
            entityType: 'ijin_prinsip',
            entityId: ijinRow.id,
            after: ijinAfter(ijinRow),
            reason,
          });
        }
        created += 1;
      }
      return created;
    }

    if (plan.dataSet === 'recurring-ops') {
      for (const planned of plan.recurringOps) {
        const [row] = await tx
          .insert(recurringOpsItems)
          .values({ ...planned.values, createdBy: userId, updatedBy: userId })
          .returning();
        if (!row) throw new Error('failed to create the recurring ops item');
        await storeCustomFieldValues(
          tx,
          'recurring_ops_item',
          row.id,
          definitions,
          planned.customFieldValues,
          userId,
        );
        await recordAudit(tx, {
          actorUserId: userId,
          action: 'create',
          entityType: 'recurring_ops_item',
          entityId: row.id,
          after: withCustomFields(recurringOpsAfter(row), definitions, planned.customFieldValues),
          reason,
        });
        created += 1;
      }
      return created;
    }

    for (const planned of plan.allocations) {
      const [row] = await tx
        .insert(projectYearAllocations)
        .values({ ...planned.values, createdBy: userId, updatedBy: userId })
        .returning();
      if (!row) throw new Error('failed to create the project year allocation');
      await storeCustomFieldValues(
        tx,
        'project_year_allocation',
        row.id,
        definitions,
        planned.customFieldValues,
        userId,
      );
      await recordAudit(tx, {
        actorUserId: userId,
        action: 'create',
        entityType: 'project_year_allocation',
        entityId: row.id,
        after: withCustomFields(
          allocationAfter(row),
          definitions,
          planned.customFieldValues,
        ),
        reason,
      });
      created += 1;
    }
    return created;
  });
}
