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
import { NO_DELTAS, applyDeltas, type ComponentAmounts } from '@/domain/revisions';
import { loadCorrectionMarkers } from './correction-queries';
import { loadExecutionAggregates, type ExecutionAggregates, type ExecutionTotals } from './execution-aggregates';
import { getRevisionDeltasForEntities } from './revision-queries';

/**
 * The division report (#167): budget and spend from the owner's perspective.
 *
 * There is no separate Division entity: a division is represented by the
 * Owner value on an annual program or a recurring ops item (the budget owned)
 * and by the Owner value on a project (the projects run). The two tables
 * answer different questions and are never netted against each other:
 *
 * - Budget owned: annual programs and recurring ops grouped by their own owner
 *   and fiscal year. All project consumption counts under the annual program's
 *   owner, whatever the project's owner is.
 * - Projects run: project year allocations, commitments and spend grouped by
 *   the project's owner and the allocation's fiscal year. There is no
 *   remaining column because the budget belongs to the program owner.
 *
 * Owners are trimmed and grouped case-insensitively across all record types.
 * The display spelling is one canonical spelling per group (most frequent,
 * then lexical) and a blank owner is the Unassigned group, ordered last. The
 * owner is always the live value stored on the record: there are no owner
 * snapshots.
 *
 * Effective budgets and allocations include posted revision deltas. Carry-in
 * is separate. Remaining follows the program money line and recurring ops
 * definition: available minus open commitments minus current-year spend, so
 * cross-year settlements and prior-year openings never reduce it.
 *
 * The correction marker is derived from the audit trail like every other
 * report: an Owner x fiscal-year row is marked when any underlying record that
 * contributes to it was corrected after close. Totals always sum the live
 * figures and are never marked.
 */

export const UNASSIGNED_OWNER = 'Unassigned';

export interface DivisionProgramRecord {
  id: string;
  fiscalYear: number;
  owner: string | null;
  capexBudget: number;
  opexBudget: number;
  carryInCapex: number;
  carryInOpex: number;
}

export interface DivisionProjectRecord {
  id: string;
  owner: string | null;
}

export interface DivisionAllocationRecord {
  id: string;
  projectId: string;
  programId: string;
  fiscalYear: number;
  allocationCapex: number;
  allocationOpex: number;
}

export interface DivisionRecurringRecord {
  id: string;
  fiscalYear: number;
  owner: string | null;
  opexBudget: number;
  carryInOpex: number;
}

export interface DivisionAllocationCommitment {
  id: string;
  allocationId: string;
}

export interface DivisionProgramComponent {
  effectiveBudget: number;
  carryIn: number;
  available: number;
  allocated: number;
  unallocated: number;
  committed: number;
  spent: number;
  remaining: number;
}

export interface DivisionRecurringOpsAmounts {
  budget: number;
  carryIn: number;
  committed: number;
  spent: number;
  remaining: number;
}

export interface DivisionProjectComponent {
  allocated: number;
  committed: number;
  spent: number;
}

export interface DivisionBudgetOwnedRow {
  /** Normalised grouping key; the empty string is the Unassigned group. */
  ownerKey: string;
  /** Canonical display spelling of the group, or Unassigned. */
  owner: string;
  fiscalYear: number;
  /** True when any contributing record was corrected after close. */
  corrected: boolean;
  programs: {
    capex: DivisionProgramComponent;
    opex: DivisionProgramComponent;
  };
  recurringOps: DivisionRecurringOpsAmounts;
}

export interface DivisionProjectsRunRow {
  ownerKey: string;
  owner: string;
  fiscalYear: number;
  /** True when any contributing record was corrected after close. */
  corrected: boolean;
  capex: DivisionProjectComponent;
  opex: DivisionProjectComponent;
}

export interface DivisionReportTotals {
  budgetOwned: {
    programs: {
      capex: DivisionProgramComponent;
      opex: DivisionProgramComponent;
    };
    recurringOps: DivisionRecurringOpsAmounts;
  };
  projectsRun: {
    capex: DivisionProjectComponent;
    opex: DivisionProjectComponent;
  };
}

export interface DivisionReport {
  budgetOwned: DivisionBudgetOwnedRow[];
  projectsRun: DivisionProjectsRunRow[];
  totals: DivisionReportTotals;
}

export interface DivisionReportInput {
  programs: readonly DivisionProgramRecord[];
  projects: readonly DivisionProjectRecord[];
  allocations: readonly DivisionAllocationRecord[];
  recurringOps: readonly DivisionRecurringRecord[];
  programDeltas?: ReadonlyMap<string, ComponentAmounts>;
  allocationDeltas?: ReadonlyMap<string, ComponentAmounts>;
  execution: Pick<ExecutionAggregates, 'byProgram' | 'byAllocation' | 'byRecurringItem'>;
  /** Program rows whose figures rest on a corrected program, allocation or commitment. */
  correctedPrograms?: ReadonlySet<string>;
  /** Recurring ops rows whose figures rest on a corrected item or commitment. */
  correctedRecurringItems?: ReadonlySet<string>;
  /** Every corrected record id in the plan, for project/allocation/commitment matching. */
  correctedRecords?: ReadonlySet<string>;
  /** Non-voided commitment entries attached to project year allocations. */
  allocationCommitments?: readonly DivisionAllocationCommitment[];
}

type ExecutionSubset = Pick<
  ExecutionTotals,
  | 'commitmentCapex'
  | 'commitmentOpex'
  | 'openCommitmentCapex'
  | 'openCommitmentOpex'
  | 'spendCapex'
  | 'spendOpex'
  | 'currentSpendCapex'
  | 'currentSpendOpex'
>;

const ZERO_EXECUTION: ExecutionSubset = {
  commitmentCapex: 0,
  commitmentOpex: 0,
  openCommitmentCapex: 0,
  openCommitmentOpex: 0,
  spendCapex: 0,
  spendOpex: 0,
  currentSpendCapex: 0,
  currentSpendOpex: 0,
};

const ZERO_COMPONENT: ComponentAmounts = { capex: 0, opex: 0 };

function emptyProgramComponent(): DivisionProgramComponent {
  return {
    effectiveBudget: 0,
    carryIn: 0,
    available: 0,
    allocated: 0,
    unallocated: 0,
    committed: 0,
    spent: 0,
    remaining: 0,
  };
}

function emptyRecurringOpsAmounts(): DivisionRecurringOpsAmounts {
  return { budget: 0, carryIn: 0, committed: 0, spent: 0, remaining: 0 };
}

function emptyProjectComponent(): DivisionProjectComponent {
  return { allocated: 0, committed: 0, spent: 0 };
}

/** Trim the value and fold case for grouping; blank is the Unassigned key. */
function ownerKeyOf(owner: string | null | undefined): string {
  const trimmed = (owner ?? '').trim();
  return trimmed === '' ? '' : trimmed.toLowerCase();
}

/**
 * One canonical display spelling per owner group, chosen deterministically:
 * the most frequent spelling in scope, ties broken lexically. Unassigned has
 * no spelling of its own.
 */
function buildCanonicalOwners(sources: readonly (string | null | undefined)[]): Map<string, string> {
  const spellingsByKey = new Map<string, Map<string, number>>();
  for (const owner of sources) {
    const key = ownerKeyOf(owner);
    if (key === '') continue;
    const spelling = (owner ?? '').trim();
    const counts = spellingsByKey.get(key) ?? new Map<string, number>();
    counts.set(spelling, (counts.get(spelling) ?? 0) + 1);
    spellingsByKey.set(key, counts);
  }

  const canonical = new Map<string, string>([['', UNASSIGNED_OWNER]]);
  for (const [key, counts] of spellingsByKey) {
    let best = '';
    let bestCount = -1;
    for (const [spelling, count] of counts) {
      if (count > bestCount || (count === bestCount && spelling < best)) {
        best = spelling;
        bestCount = count;
      }
    }
    canonical.set(key, best);
  }
  return canonical;
}

function compareOwnerKeys(left: string, right: string): number {
  if (left === right) return 0;
  // Unassigned (the blank key) is always the last owner group.
  if (left === '') return 1;
  if (right === '') return -1;
  return left < right ? -1 : 1;
}

function flattenGroups<T extends { ownerKey: string; fiscalYear: number }>(
  groups: Map<string, Map<number, T>>,
): T[] {
  const rows: T[] = [];
  for (const byYear of groups.values()) {
    for (const row of byYear.values()) rows.push(row);
  }
  rows.sort(
    (left, right) =>
      compareOwnerKeys(left.ownerKey, right.ownerKey) || left.fiscalYear - right.fiscalYear,
  );
  return rows;
}

function addProgramComponent(total: DivisionProgramComponent, row: DivisionProgramComponent): void {
  total.effectiveBudget += row.effectiveBudget;
  total.carryIn += row.carryIn;
  total.available += row.available;
  total.allocated += row.allocated;
  total.unallocated += row.unallocated;
  total.committed += row.committed;
  total.spent += row.spent;
  total.remaining += row.remaining;
}

function addRecurringOpsAmounts(
  total: DivisionRecurringOpsAmounts,
  row: DivisionRecurringOpsAmounts,
): void {
  total.budget += row.budget;
  total.carryIn += row.carryIn;
  total.committed += row.committed;
  total.spent += row.spent;
  total.remaining += row.remaining;
}

function addProjectComponent(total: DivisionProjectComponent, row: DivisionProjectComponent): void {
  total.allocated += row.allocated;
  total.committed += row.committed;
  total.spent += row.spent;
}

/**
 * The pure division-report aggregation: no database, no formatting. The query
 * loader below feeds it the live rows, execution aggregates, revision deltas
 * and correction markers; the unit tests feed it fixtures.
 */
export function buildDivisionReport(input: DivisionReportInput): DivisionReport {
  const programDeltas = input.programDeltas ?? new Map<string, ComponentAmounts>();
  const allocationDeltas = input.allocationDeltas ?? new Map<string, ComponentAmounts>();
  const correctedPrograms = input.correctedPrograms ?? new Set<string>();
  const correctedRecurringItems = input.correctedRecurringItems ?? new Set<string>();
  const correctedRecords = input.correctedRecords ?? new Set<string>();
  const allocationCommitments = input.allocationCommitments ?? [];

  const canonical = buildCanonicalOwners([
    ...input.programs.map((program) => program.owner),
    ...input.projects.map((project) => project.owner),
    ...input.recurringOps.map((item) => item.owner),
  ]);

  const budgetGroups = new Map<string, Map<number, DivisionBudgetOwnedRow>>();
  const budgetsByOwnerAndYear = (ownerKey: string, fiscalYear: number): DivisionBudgetOwnedRow => {
    let byYear = budgetGroups.get(ownerKey);
    if (!byYear) {
      byYear = new Map<number, DivisionBudgetOwnedRow>();
      budgetGroups.set(ownerKey, byYear);
    }
    let row = byYear.get(fiscalYear);
    if (!row) {
      row = {
        ownerKey,
        owner: canonical.get(ownerKey) ?? UNASSIGNED_OWNER,
        fiscalYear,
        corrected: false,
        programs: { capex: emptyProgramComponent(), opex: emptyProgramComponent() },
        recurringOps: emptyRecurringOpsAmounts(),
      };
      byYear.set(fiscalYear, row);
    }
    return row;
  };

  // Effective allocations per program feed both the program's allocated money
  // and the projects-run table. A de-allocation is a posted revision line too.
  const allocatedByProgram = new Map<string, ComponentAmounts>();
  for (const allocation of input.allocations) {
    const delta = allocationDeltas.get(allocation.id) ?? NO_DELTAS;
    const effective = applyDeltas(
      { capex: allocation.allocationCapex, opex: allocation.allocationOpex },
      delta,
    );
    const current = allocatedByProgram.get(allocation.programId) ?? { capex: 0, opex: 0 };
    current.capex += effective.capex;
    current.opex += effective.opex;
    allocatedByProgram.set(allocation.programId, current);
  }

  for (const program of input.programs) {
    const delta = programDeltas.get(program.id) ?? NO_DELTAS;
    const effective = applyDeltas(
      { capex: program.capexBudget, opex: program.opexBudget },
      delta,
    );
    const allocated = allocatedByProgram.get(program.id) ?? ZERO_COMPONENT;
    const execution = input.execution.byProgram.get(program.id) ?? ZERO_EXECUTION;
    const row = budgetsByOwnerAndYear(ownerKeyOf(program.owner), program.fiscalYear);

    const capexAvailable = effective.capex + program.carryInCapex;
    const capex = row.programs.capex;
    capex.effectiveBudget += effective.capex;
    capex.carryIn += program.carryInCapex;
    capex.available += capexAvailable;
    capex.allocated += allocated.capex;
    capex.unallocated += capexAvailable - allocated.capex;
    capex.committed += execution.commitmentCapex;
    capex.spent += execution.spendCapex;
    capex.remaining +=
      capexAvailable - execution.openCommitmentCapex - execution.currentSpendCapex;

    const opexAvailable = effective.opex + program.carryInOpex;
    const opex = row.programs.opex;
    opex.effectiveBudget += effective.opex;
    opex.carryIn += program.carryInOpex;
    opex.available += opexAvailable;
    opex.allocated += allocated.opex;
    opex.unallocated += opexAvailable - allocated.opex;
    opex.committed += execution.commitmentOpex;
    opex.spent += execution.spendOpex;
    opex.remaining +=
      opexAvailable - execution.openCommitmentOpex - execution.currentSpendOpex;

    if (correctedPrograms.has(program.id)) row.corrected = true;
  }

  for (const item of input.recurringOps) {
    const execution = input.execution.byRecurringItem.get(item.id) ?? ZERO_EXECUTION;
    const row = budgetsByOwnerAndYear(ownerKeyOf(item.owner), item.fiscalYear);
    const available = item.opexBudget + item.carryInOpex;
    row.recurringOps.budget += item.opexBudget;
    row.recurringOps.carryIn += item.carryInOpex;
    row.recurringOps.committed += execution.commitmentOpex;
    row.recurringOps.spent += execution.spendOpex;
    row.recurringOps.remaining +=
      available - execution.openCommitmentOpex - execution.currentSpendOpex;
    if (correctedRecurringItems.has(item.id)) row.corrected = true;
  }

  const projectOwnerById = new Map(
    input.projects.map((project) => [project.id, project.owner] as const),
  );
  const projectGroups = new Map<string, Map<number, DivisionProjectsRunRow>>();
  const projectsByOwnerAndYear = (ownerKey: string, fiscalYear: number): DivisionProjectsRunRow => {
    let byYear = projectGroups.get(ownerKey);
    if (!byYear) {
      byYear = new Map<number, DivisionProjectsRunRow>();
      projectGroups.set(ownerKey, byYear);
    }
    let row = byYear.get(fiscalYear);
    if (!row) {
      row = {
        ownerKey,
        owner: canonical.get(ownerKey) ?? UNASSIGNED_OWNER,
        fiscalYear,
        corrected: false,
        capex: emptyProjectComponent(),
        opex: emptyProjectComponent(),
      };
      byYear.set(fiscalYear, row);
    }
    return row;
  };

  // A corrected commitment row marks the allocation row it moves; a corrected
  // project record marks every fiscal year of that project; a corrected
  // allocation marks only its own row.
  const correctedAllocationIds = new Set<string>();
  for (const link of allocationCommitments) {
    if (correctedRecords.has(link.id)) correctedAllocationIds.add(link.allocationId);
  }

  for (const allocation of input.allocations) {
    const owner = projectOwnerById.get(allocation.projectId) ?? null;
    const row = projectsByOwnerAndYear(ownerKeyOf(owner), allocation.fiscalYear);
    const delta = allocationDeltas.get(allocation.id) ?? NO_DELTAS;
    const effective = applyDeltas(
      { capex: allocation.allocationCapex, opex: allocation.allocationOpex },
      delta,
    );
    const execution = input.execution.byAllocation.get(allocation.id) ?? ZERO_EXECUTION;
    row.capex.allocated += effective.capex;
    row.capex.committed += execution.commitmentCapex;
    row.capex.spent += execution.spendCapex;
    row.opex.allocated += effective.opex;
    row.opex.committed += execution.commitmentOpex;
    row.opex.spent += execution.spendOpex;

    if (
      correctedRecords.has(allocation.projectId) ||
      correctedRecords.has(allocation.id) ||
      correctedAllocationIds.has(allocation.id)
    ) {
      row.corrected = true;
    }
  }

  const budgetOwned = flattenGroups(budgetGroups);
  const projectsRun = flattenGroups(projectGroups);

  const totals: DivisionReportTotals = {
    budgetOwned: {
      programs: { capex: emptyProgramComponent(), opex: emptyProgramComponent() },
      recurringOps: emptyRecurringOpsAmounts(),
    },
    projectsRun: {
      capex: emptyProjectComponent(),
      opex: emptyProjectComponent(),
    },
  };
  for (const row of budgetOwned) {
    addProgramComponent(totals.budgetOwned.programs.capex, row.programs.capex);
    addProgramComponent(totals.budgetOwned.programs.opex, row.programs.opex);
    addRecurringOpsAmounts(totals.budgetOwned.recurringOps, row.recurringOps);
  }
  for (const row of projectsRun) {
    addProjectComponent(totals.projectsRun.capex, row.capex);
    addProjectComponent(totals.projectsRun.opex, row.opex);
  }

  return { budgetOwned, projectsRun, totals };
}

/**
 * Loads the live division report for one strategic plan: every fiscal year,
 * non-voided annual programs, projects, project year allocations and recurring
 * ops items, with effective revisions, carry-in, execution aggregates and the
 * corrected-after-close markers.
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
      .select({ id: projects.id, owner: projects.owner })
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
  const [deltas, execution, markers] = await Promise.all([
    getRevisionDeltasForEntities({
      programIds: programRows.map((row) => row.id),
      allocationIds,
    }),
    loadExecutionAggregates(planId),
    loadCorrectionMarkers(planId),
  ]);

  const correctedIds = [...markers.corrected];
  const correctedCommitmentLinks =
    allocationIds.length === 0 || correctedIds.length === 0
      ? []
      : (
          await db
            .select({
              id: commitmentEntries.id,
              allocationId: commitmentEntries.projectYearAllocationId,
            })
            .from(commitmentEntries)
            .where(
              and(
                isNull(commitmentEntries.voidedAt),
                inArray(commitmentEntries.projectYearAllocationId, allocationIds),
                inArray(commitmentEntries.id, correctedIds),
              ),
            )
        ).flatMap((row) =>
          row.allocationId ? [{ id: row.id, allocationId: row.allocationId }] : [],
        );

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
    allocationCommitments: correctedCommitmentLinks,
  });
}
