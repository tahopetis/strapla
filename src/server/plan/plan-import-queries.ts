import { and, eq, isNull, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import {
  annualPlans,
  annualPrograms,
  carryOverEntries,
  projectYearAllocations,
  projects,
  strategicInitiatives,
  strategicPlans,
  type AnnualPlan,
  type StrategicPlan,
} from '@/db/schema';
import {
  planImportGuardError,
  planImportSurfaceGuardError,
  type PlanImportSurfaceState,
} from '@/domain/plan-import';
import {
  PLAN_IMPORT_DATA_SETS,
  type PlanImportDataSetId,
} from '@/lib/plan-import/field-list';
import type {
  PlanImportContext,
  PlanProgramRef,
  PlanProjectRef,
} from './plan-import-plan';

/**
 * The one read the plan-data import scene needs (#110).
 *
 * It loads the target annual plan with its strategic plan, the previous fiscal
 * year's annual plan, the counts the ordering guard reads and the code tables
 * the pure planner resolves a file against. The page and the server action both
 * use this scene, so the guard the page renders and the guard the action
 * enforces can never disagree.
 */
export interface PlanImportDataSetStatus {
  available: boolean;
  /** Why this data set cannot run, or null when it can. */
  message: string | null;
}

export interface PlanImportScene {
  annualPlan: AnnualPlan;
  strategicPlan: StrategicPlan;
  /** FY - 1's annual plan in the same strategic plan, when it exists. */
  previousAnnualPlan: AnnualPlan | null;
  fiscalYear: number;
  /** The values the ordering guard reads, exposed so both surfaces agree. */
  surface: PlanImportSurfaceState;
  /** The surface-wide refusal (draft, previous close, carry entries), or null. */
  guardError: string | null;
  /** Each data set's own refusal: the surface one first, then its occupancy rule. */
  dataSetStatus: Record<PlanImportDataSetId, PlanImportDataSetStatus>;
  context: PlanImportContext;
}

/**
 * A program code repeats year over year through the continuation link, so the
 * code table keeps exactly one program per code: the target year's program wins
 * because a project and an allocation refer to it, then the most recent earlier
 * year (the natural continuation target), then the earliest later year. The
 * planner still checks each row's own rules against the reference it resolves.
 */
function preferProgram(
  current: PlanProgramRef | undefined,
  candidate: PlanProgramRef,
  fiscalYear: number,
): boolean {
  if (!current) return true;
  const rank = (ref: PlanProgramRef): number =>
    ref.fiscalYear === fiscalYear ? 0 : ref.fiscalYear < fiscalYear ? 1 : 2;
  const candidateRank = rank(candidate);
  const currentRank = rank(current);
  if (candidateRank !== currentRank) return candidateRank < currentRank;
  if (candidateRank === 1) return candidate.fiscalYear > current.fiscalYear;
  if (candidateRank === 2) return candidate.fiscalYear < current.fiscalYear;
  return false;
}

/**
 * Loads the import scene, or null when the annual plan does not exist. The
 * target year is fixed by the annual plan; the previous year is looked up in the
 * same strategic plan, so a plan's first year has no predecessor.
 */
export async function getPlanImportScene(annualPlanId: string): Promise<PlanImportScene | null> {
  const db = getDb();

  const headerRows = await db
    .select({ annualPlan: annualPlans, strategicPlan: strategicPlans })
    .from(annualPlans)
    .innerJoin(strategicPlans, eq(annualPlans.planId, strategicPlans.id))
    .where(eq(annualPlans.id, annualPlanId))
    .limit(1);
  const header = headerRows[0];
  if (!header) return null;

  const { annualPlan, strategicPlan } = header;
  const fiscalYear = annualPlan.fiscalYear;

  const [
    previousRows,
    programCountRows,
    allocationCountRows,
    carryCountRows,
    initiativeRows,
    programRows,
    occupiedProgramRows,
    projectRows,
    occupiedAllocationRows,
  ] = await Promise.all([
    // The previous fiscal year's annual plan in this strategic plan.
    db
      .select()
      .from(annualPlans)
      .where(
        and(
          eq(annualPlans.planId, strategicPlan.id),
          eq(annualPlans.fiscalYear, fiscalYear - 1),
        ),
      )
      .limit(1),
    // Live (not voided) programs already in the target year.
    db
      .select({ count: sql<string>`count(*)::text` })
      .from(annualPrograms)
      .where(
        and(eq(annualPrograms.annualPlanId, annualPlan.id), isNull(annualPrograms.voidedAt)),
      ),
    // Live (not voided) project year allocations already in the target year.
    db
      .select({ count: sql<string>`count(*)::text` })
      .from(projectYearAllocations)
      .where(
        and(
          eq(projectYearAllocations.annualPlanId, annualPlan.id),
          isNull(projectYearAllocations.voidedAt),
        ),
      ),
    // Carry-over ledger entries already targeting the year.
    db
      .select({ count: sql<string>`count(*)::text` })
      .from(carryOverEntries)
      .where(eq(carryOverEntries.targetAnnualPlanId, annualPlan.id)),
    // The plan's strategic initiatives, for the siCode lookup.
    db
      .select({ id: strategicInitiatives.id, code: strategicInitiatives.code })
      .from(strategicInitiatives)
      .where(
        and(
          eq(strategicInitiatives.planId, strategicPlan.id),
          isNull(strategicInitiatives.voidedAt),
        ),
      ),
    // Every live program of the plan across all its years, for the code tables.
    db
      .select({
        id: annualPrograms.id,
        code: annualPrograms.code,
        fiscalYear: annualPlans.fiscalYear,
        siId: annualPrograms.siId,
        annualPlanId: annualPrograms.annualPlanId,
      })
      .from(annualPrograms)
      .innerJoin(annualPlans, eq(annualPrograms.annualPlanId, annualPlans.id))
      .where(
        and(eq(annualPlans.planId, strategicPlan.id), isNull(annualPrograms.voidedAt)),
      ),
    // Every program code already recorded in the target year, voided included:
    // the unique index is not partial, so a voided program still owns its code.
    db
      .select({ code: annualPrograms.code })
      .from(annualPrograms)
      .where(eq(annualPrograms.annualPlanId, annualPlan.id)),
    // Every project of the deployment with the SI of its originating program.
    db
      .select({
        id: projects.id,
        code: projects.code,
        startFiscalYear: projects.startFiscalYear,
        endFiscalYear: projects.endFiscalYear,
        originatingProgramId: projects.originatingProgramId,
        siId: strategicInitiatives.id,
      })
      .from(projects)
      .innerJoin(annualPrograms, eq(projects.originatingProgramId, annualPrograms.id))
      .innerJoin(strategicInitiatives, eq(annualPrograms.siId, strategicInitiatives.id)),
    // Every project code that already holds an allocation in the target year,
    // voided included: the unique index is not partial.
    db
      .select({ code: projects.code })
      .from(projectYearAllocations)
      .innerJoin(projects, eq(projectYearAllocations.projectId, projects.id))
      .where(eq(projectYearAllocations.annualPlanId, annualPlan.id)),
  ]);

  const previousAnnualPlan = previousRows[0] ?? null;

  const initiativeIdByCode = new Map<string, string>();
  for (const initiative of initiativeRows) {
    initiativeIdByCode.set(initiative.code, initiative.id);
  }

  const programsByCode = new Map<string, PlanProgramRef>();
  const targetProgramCodes = new Set<string>();
  for (const program of programRows) {
    if (program.fiscalYear === fiscalYear) targetProgramCodes.add(program.code);
    const current = programsByCode.get(program.code);
    if (preferProgram(current, program, fiscalYear)) {
      programsByCode.set(program.code, program);
    }
  }

  const occupiedProgramCodes = new Set(occupiedProgramRows.map((row) => row.code));

  const existingProjectCodes = new Set<string>();
  const projectsByCode = new Map<string, PlanProjectRef>();
  for (const project of projectRows) {
    existingProjectCodes.add(project.code);
    projectsByCode.set(project.code, project);
  }

  const occupiedAllocationProjectCodes = new Set(
    occupiedAllocationRows.map((row) => row.code),
  );

  const surface: PlanImportSurfaceState = {
    fiscalYear,
    previousFiscalYear: previousAnnualPlan ? previousAnnualPlan.fiscalYear : null,
    previousAnnualPlanStatus: previousAnnualPlan?.status ?? null,
    targetStatus: annualPlan.status,
    liveProgramCount: Number(programCountRows[0]?.count ?? '0'),
    liveAllocationCount: Number(allocationCountRows[0]?.count ?? '0'),
    carryEntryCount: Number(carryCountRows[0]?.count ?? '0'),
  };

  // One status per data set, in field-list order: the surface refusal blocks
  // every set, and each set then only answers for its own occupancy.
  const dataSetStatus = {} as Record<PlanImportDataSetId, PlanImportDataSetStatus>;
  for (const dataSet of Object.keys(PLAN_IMPORT_DATA_SETS) as PlanImportDataSetId[]) {
    const message = planImportGuardError({ ...surface, dataSet });
    dataSetStatus[dataSet] = { available: message === null, message };
  }

  return {
    annualPlan,
    strategicPlan,
    previousAnnualPlan,
    fiscalYear,
    surface,
    guardError: planImportSurfaceGuardError(surface),
    dataSetStatus,
    context: {
      annualPlanId: annualPlan.id,
      fiscalYear,
      planStartFiscalYear: strategicPlan.startFiscalYear,
      planEndFiscalYear: strategicPlan.endFiscalYear,
      initiativeIdByCode,
      programsByCode,
      targetProgramCodes,
      occupiedProgramCodes,
      existingProjectCodes,
      projectsByCode,
      occupiedAllocationProjectCodes,
    },
  };
}
