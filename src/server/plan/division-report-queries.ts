import { and, eq, inArray, isNull } from 'drizzle-orm';
import { getDb } from '@/db/client';
import {
  annualPlans,
  annualPrograms,
  commitmentEntries,
  projects,
  projectYearAllocations,
  recurringOpsItems,
} from '@/db/schema';
import {
  buildDivisionReport,
  type DivisionAllocationCommitment,
  type DivisionReport,
} from '@/domain/division-report';
import { loadCorrectionMarkers } from './correction-queries';
import { loadExecutionAggregates } from './execution-aggregates';
import { getRevisionDeltasForEntities } from './revision-queries';

/**
 * Loads the live division report for one strategic plan: every fiscal year,
 * non-voided annual programs, projects, project year allocations and recurring
 * ops items, with effective revisions, carry-in, execution aggregates and the
 * corrected-after-close markers.
 *
 * The pure aggregation and its types live in `src/domain/division-report.ts`;
 * this module only reads the database rows the aggregation needs. Cancelled
 * projects are passed through with their status so the domain aggregation can
 * exclude them and their allocations from both tables.
 */
export async function getDivisionReport(planId: string): Promise<DivisionReport> {
  const db = getDb();

  const [programRows, projectRows, allocationRows, recurringRows] = await Promise.all([
    db
      .select({
        id: annualPrograms.id,
        fiscalYear: annualPlans.fiscalYear,
        owner: annualPrograms.owner,
        capexBudget: annualPrograms.capexBudget,
        opexBudget: annualPrograms.opexBudget,
        carryInCapex: annualPrograms.carryInCapex,
        carryInOpex: annualPrograms.carryInOpex,
      })
      .from(annualPrograms)
      .innerJoin(annualPlans, eq(annualPrograms.annualPlanId, annualPlans.id))
      .where(and(eq(annualPlans.planId, planId), isNull(annualPrograms.voidedAt)))
      .orderBy(annualPlans.fiscalYear, annualPrograms.code),
    db
      .select({ id: projects.id, owner: projects.owner, status: projects.status })
      .from(projects)
      .innerJoin(annualPrograms, eq(projects.originatingProgramId, annualPrograms.id))
      .innerJoin(annualPlans, eq(annualPrograms.annualPlanId, annualPlans.id))
      .where(and(eq(annualPlans.planId, planId), isNull(annualPrograms.voidedAt))),
    db
      .select({
        id: projectYearAllocations.id,
        projectId: projectYearAllocations.projectId,
        programId: projectYearAllocations.annualProgramId,
        fiscalYear: annualPlans.fiscalYear,
        allocationCapex: projectYearAllocations.allocationCapex,
        allocationOpex: projectYearAllocations.allocationOpex,
      })
      .from(projectYearAllocations)
      .innerJoin(annualPlans, eq(projectYearAllocations.annualPlanId, annualPlans.id))
      .innerJoin(annualPrograms, eq(projectYearAllocations.annualProgramId, annualPrograms.id))
      .where(
        and(
          eq(annualPlans.planId, planId),
          isNull(projectYearAllocations.voidedAt),
          isNull(annualPrograms.voidedAt),
        ),
      ),
    db
      .select({
        id: recurringOpsItems.id,
        fiscalYear: annualPlans.fiscalYear,
        owner: recurringOpsItems.owner,
        opexBudget: recurringOpsItems.opexBudget,
        carryInOpex: recurringOpsItems.carryInOpex,
      })
      .from(recurringOpsItems)
      .innerJoin(annualPlans, eq(recurringOpsItems.annualPlanId, annualPlans.id))
      .where(and(eq(annualPlans.planId, planId), isNull(recurringOpsItems.voidedAt))),
  ]);

  const allocationIds = allocationRows.map((row) => row.id);
  const [deltas, execution, markers, allocationCommitments] = await Promise.all([
    getRevisionDeltasForEntities({
      programIds: programRows.map((row) => row.id),
      allocationIds,
    }),
    loadExecutionAggregates(planId),
    loadCorrectionMarkers(planId),
    allocationIds.length === 0
      ? Promise.resolve<DivisionAllocationCommitment[]>([])
      : db
          .select({
            id: commitmentEntries.id,
            allocationId: commitmentEntries.projectYearAllocationId,
          })
          .from(commitmentEntries)
          .where(
            and(
              isNull(commitmentEntries.voidedAt),
              inArray(commitmentEntries.projectYearAllocationId, allocationIds),
            ),
          )
          .then((rows) =>
            rows.flatMap((row) =>
              row.allocationId ? [{ id: row.id, allocationId: row.allocationId }] : [],
            ),
          ),
  ]);

  return buildDivisionReport({
    programs: programRows,
    projects: projectRows,
    allocations: allocationRows,
    recurringOps: recurringRows,
    programDeltas: deltas.byProgram,
    allocationDeltas: deltas.byAllocation,
    execution,
    correctedPrograms: markers.programs,
    correctedRecurringItems: markers.recurringItems,
    correctedRecords: markers.corrected,
    allocationCommitments,
  });
}
