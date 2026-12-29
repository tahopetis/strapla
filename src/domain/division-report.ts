import { programBudgetPosition } from './funding';
import { remaining } from './money';
import {
  canonicalOwnerSpellings,
  ownerGroupKey,
  UNASSIGNED_OWNER_LABEL,
} from './owner';
import { NO_DELTAS, applyDeltas, type ComponentAmounts } from './revisions';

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
  /** Project status; a cancelled project is voided and excluded from the report. */
  status?: 'active' | 'cancelled';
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

export interface DivisionExecutionAmounts {
  commitmentCapex: number;
  commitmentOpex: number;
  openCommitmentCapex: number;
  openCommitmentOpex: number;
  spendCapex: number;
  spendOpex: number;
  currentSpendCapex: number;
  currentSpendOpex: number;
}

export interface DivisionReportInput {
  programs: readonly DivisionProgramRecord[];
  projects: readonly DivisionProjectRecord[];
  allocations: readonly DivisionAllocationRecord[];
  recurringOps: readonly DivisionRecurringRecord[];
  programDeltas?: ReadonlyMap<string, ComponentAmounts>;
  allocationDeltas?: ReadonlyMap<string, ComponentAmounts>;
  execution: {
    byProgram: ReadonlyMap<string, DivisionExecutionAmounts>;
    byAllocation: ReadonlyMap<string, DivisionExecutionAmounts>;
    byRecurringItem: ReadonlyMap<string, DivisionExecutionAmounts>;
  };
  /** Program rows whose figures rest on a corrected program, allocation or commitment. */
  correctedPrograms?: ReadonlySet<string>;
  /** Recurring ops rows whose figures rest on a corrected item or commitment. */
  correctedRecurringItems?: ReadonlySet<string>;
  /** Every corrected record id in the plan, for project/allocation/commitment matching. */
  correctedRecords?: ReadonlySet<string>;
  /** Non-voided commitment entries attached to project year allocations. */
  allocationCommitments?: readonly DivisionAllocationCommitment[];
}

type ExecutionSubset = DivisionExecutionAmounts;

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

function programPosition(input: {
  capexBudget: number;
  opexBudget: number;
  carryInCapex: number;
  carryInOpex: number;
  allocatedCapex: number;
  allocatedOpex: number;
}) {
  return programBudgetPosition(input);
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

  // A cancelled project is the project void path: its allocations, commitments
  // and spend are excluded from both tables and from the program consumption.
  const cancelledProjectIds = new Set(
    input.projects.filter((project) => project.status === 'cancelled').map((project) => project.id),
  );
  const activeProjects = input.projects.filter((project) => project.status !== 'cancelled');
  const activeAllocations = input.allocations.filter(
    (allocation) => !cancelledProjectIds.has(allocation.projectId),
  );
  const cancelledAllocations = input.allocations.filter((allocation) =>
    cancelledProjectIds.has(allocation.projectId),
  );

  const canonical = new Map<string, string>([['', UNASSIGNED_OWNER_LABEL]]);
  for (const [key, spelling] of canonicalOwnerSpellings([
    ...input.programs.map((program) => program.owner),
    ...activeProjects.map((project) => project.owner),
    ...input.recurringOps.map((item) => item.owner),
  ])) {
    canonical.set(key, spelling);
  }

  // Execution of cancelled-project allocations is subtracted from the program
  // aggregate (execution.byProgram includes every allocation of the program).
  const cancelledByProgram = new Map<string, DivisionExecutionAmounts>();
  for (const allocation of cancelledAllocations) {
    const execution = input.execution.byAllocation.get(allocation.id);
    if (!execution) continue;
    const current = cancelledByProgram.get(allocation.programId) ?? ZERO_EXECUTION;
    cancelledByProgram.set(allocation.programId, {
      commitmentCapex: current.commitmentCapex + execution.commitmentCapex,
      commitmentOpex: current.commitmentOpex + execution.commitmentOpex,
      openCommitmentCapex: current.openCommitmentCapex + execution.openCommitmentCapex,
      openCommitmentOpex: current.openCommitmentOpex + execution.openCommitmentOpex,
      spendCapex: current.spendCapex + execution.spendCapex,
      spendOpex: current.spendOpex + execution.spendOpex,
      currentSpendCapex: current.currentSpendCapex + execution.currentSpendCapex,
      currentSpendOpex: current.currentSpendOpex + execution.currentSpendOpex,
    });
  }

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
        owner: canonical.get(ownerKey) ?? UNASSIGNED_OWNER_LABEL,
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
  for (const allocation of activeAllocations) {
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
    const rawExecution = input.execution.byProgram.get(program.id) ?? ZERO_EXECUTION;
    const excluded = cancelledByProgram.get(program.id) ?? ZERO_EXECUTION;
    const execution: DivisionExecutionAmounts = {
      commitmentCapex: rawExecution.commitmentCapex - excluded.commitmentCapex,
      commitmentOpex: rawExecution.commitmentOpex - excluded.commitmentOpex,
      openCommitmentCapex: rawExecution.openCommitmentCapex - excluded.openCommitmentCapex,
      openCommitmentOpex: rawExecution.openCommitmentOpex - excluded.openCommitmentOpex,
      spendCapex: rawExecution.spendCapex - excluded.spendCapex,
      spendOpex: rawExecution.spendOpex - excluded.spendOpex,
      currentSpendCapex: rawExecution.currentSpendCapex - excluded.currentSpendCapex,
      currentSpendOpex: rawExecution.currentSpendOpex - excluded.currentSpendOpex,
    };
    const row = budgetsByOwnerAndYear(ownerGroupKey(program.owner), program.fiscalYear);
    const position = programPosition({
      capexBudget: effective.capex,
      opexBudget: effective.opex,
      carryInCapex: program.carryInCapex,
      carryInOpex: program.carryInOpex,
      allocatedCapex: allocated.capex,
      allocatedOpex: allocated.opex,
    });

    const capex = row.programs.capex;
    capex.effectiveBudget += effective.capex;
    capex.carryIn += program.carryInCapex;
    capex.available += position.capex.available;
    capex.allocated += allocated.capex;
    capex.unallocated += position.capex.unallocated;
    capex.committed += execution.commitmentCapex;
    capex.spent += execution.spendCapex;
    capex.remaining += remaining({
      allocation: effective.capex,
      carryIn: program.carryInCapex,
      openCommitments: execution.openCommitmentCapex,
      currentYearSpend: execution.currentSpendCapex,
    });

    const opex = row.programs.opex;
    opex.effectiveBudget += effective.opex;
    opex.carryIn += program.carryInOpex;
    opex.available += position.opex.available;
    opex.allocated += allocated.opex;
    opex.unallocated += position.opex.unallocated;
    opex.committed += execution.commitmentOpex;
    opex.spent += execution.spendOpex;
    opex.remaining += remaining({
      allocation: effective.opex,
      carryIn: program.carryInOpex,
      openCommitments: execution.openCommitmentOpex,
      currentYearSpend: execution.currentSpendOpex,
    });

    if (correctedPrograms.has(program.id)) row.corrected = true;
  }

  for (const item of input.recurringOps) {
    const execution = input.execution.byRecurringItem.get(item.id) ?? ZERO_EXECUTION;
    const row = budgetsByOwnerAndYear(ownerGroupKey(item.owner), item.fiscalYear);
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
    activeProjects.map((project) => [project.id, project.owner] as const),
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
        owner: canonical.get(ownerKey) ?? UNASSIGNED_OWNER_LABEL,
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

  for (const allocation of activeAllocations) {
    const owner = projectOwnerById.get(allocation.projectId) ?? null;
    const row = projectsByOwnerAndYear(ownerGroupKey(owner), allocation.fiscalYear);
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

