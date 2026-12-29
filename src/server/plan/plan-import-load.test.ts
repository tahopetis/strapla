import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The transactional writer of the recurring plan-data import (#110). The database
 * is mocked at the module boundary, the way the other server-action tests do it:
 * the point is that every record is created with its custom-field values and one
 * audit entry carrying the load reason, and that a failure propagates out of the
 * single transaction so nothing of the data set is committed.
 */

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
  recordAudit: vi.fn(),
  saveCustomFieldValues: vi.fn(),
}));

vi.mock('@/db/client', () => ({ getDb: mocks.getDb }));
vi.mock('@/server/audit', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('@/server/custom-fields/data', () => ({
  saveCustomFieldValues: mocks.saveCustomFieldValues,
}));

import type { CustomFieldDefinition } from '@/domain/custom-fields';
import type { PlanCustomField } from './plan-import-fields';
import { writePlanImport } from './plan-import-load';
import type { PlanImportLoadPlan } from './plan-import-plan';

const USER_ID = 'user-1';
const REASON = 'Plan data — FY2028 import / LOAD-1';

const DEFINITION: CustomFieldDefinition = {
  id: 'field-1',
  entityType: 'annual_program',
  name: 'Delivery note',
  key: 'deliveryNote',
  type: 'text',
  required: false,
  description: '',
  example: '',
  position: 0,
};

const CUSTOM: PlanCustomField = {
  column: 'deliveryNote',
  label: 'Delivery note',
  definition: DEFINITION,
};

interface InsertChain {
  values: ReturnType<typeof vi.fn>;
  returning: ReturnType<typeof vi.fn>;
}

function insertChain(rows: unknown[]): InsertChain {
  const chain = {
    values: vi.fn(),
    returning: vi.fn().mockResolvedValue(rows),
  };
  chain.values.mockReturnValue(chain);
  return chain;
}

interface TxHarness {
  tx: { insert: ReturnType<typeof vi.fn> };
  transaction: ReturnType<typeof vi.fn>;
  chains: InsertChain[];
}

/** A transaction whose every insert resolves to the next prepared row set, in call order. */
function transactionWith(...rowSets: unknown[][]): TxHarness {
  const chains = rowSets.map((rows) => insertChain(rows));
  let call = 0;
  const insert = vi.fn(() => {
    const chain = chains[call];
    call += 1;
    if (!chain) throw new Error('unexpected insert');
    return chain;
  });
  const tx = { insert };
  const transaction = vi.fn(async (callback: (executor: typeof tx) => Promise<unknown>) =>
    callback(tx),
  );
  mocks.getDb.mockReturnValue({ transaction });
  return { tx, transaction, chains };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.recordAudit.mockResolvedValue(undefined);
  mocks.saveCustomFieldValues.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('writePlanImport: annual programs', () => {
  const plan: PlanImportLoadPlan = {
    dataSet: 'annual-programs',
    programs: [
      {
        line: 2,
        values: {
          annualPlanId: 'annual-1',
          siId: 'si-1',
          code: 'PRG-1',
          name: 'Platform',
          owner: 'Head of IT',
          capexBudget: 100,
          opexBudget: 50,
          prevProgramId: null,
          notes: null,
        },
        customFieldValues: { 'field-1': 'Handed over' },
      },
    ],
  };

  it('creates the program with its custom values and one audit entry', async () => {
    const { tx, transaction, chains } = transactionWith([
      {
        id: 'program-1',
        code: 'PRG-1',
        name: 'Platform',
        owner: 'Head of IT',
        capexBudget: 100,
        opexBudget: 50,
        prevProgramId: null,
        notes: null,
      },
    ]);

    const created = await writePlanImport(plan, [CUSTOM], USER_ID, REASON);

    expect(created).toBe(1);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(chains[0]?.values).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'PRG-1', createdBy: USER_ID, updatedBy: USER_ID }),
    );
    expect(mocks.saveCustomFieldValues).toHaveBeenCalledWith(tx, {
      entityType: 'annual_program',
      entityId: 'program-1',
      fields: [DEFINITION],
      values: { 'field-1': 'Handed over' },
      userId: USER_ID,
    });
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledWith(tx, {
      actorUserId: USER_ID,
      action: 'create',
      entityType: 'annual_program',
      entityId: 'program-1',
      after: {
        code: 'PRG-1',
        name: 'Platform',
        owner: 'Head of IT',
        capexBudget: 100,
        opexBudget: 50,
        prevProgramId: null,
        notes: null,
        customFields: { 'Delivery note': 'Handed over' },
      },
      reason: REASON,
    });
  });

  it('writes nothing when the entity has no custom-field definition', async () => {
    const { transaction } = transactionWith([
      {
        id: 'program-1',
        code: 'PRG-1',
        name: 'Platform',
        owner: 'Head of IT',
        capexBudget: 100,
        opexBudget: 50,
        prevProgramId: null,
        notes: null,
      },
    ]);

    await writePlanImport(
      { ...plan, programs: plan.programs.map((entry) => ({ ...entry, customFieldValues: {} })) },
      [],
      USER_ID,
      REASON,
    );

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(mocks.saveCustomFieldValues).not.toHaveBeenCalled();
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      expect.anything(),
      expect.not.objectContaining({ after: expect.objectContaining({ customFields: expect.anything() }) }),
    );
  });

  it('propagates a failure out of the single transaction, so the data set rolls back', async () => {
    const { transaction } = transactionWith([]);

    await expect(writePlanImport(plan, [CUSTOM], USER_ID, REASON)).rejects.toThrow(
      'failed to create the annual program',
    );

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});

describe('writePlanImport: projects', () => {
  const plan: PlanImportLoadPlan = {
    dataSet: 'projects',
    projects: [
      {
        line: 2,
        values: {
          originatingProgramId: 'program-1',
          code: 'PRJ-1',
          externalReference: 'DIPA-1',
          name: 'Core network',
          description: 'Replace',
          owner: 'Network Manager',
          startFiscalYear: 2028,
          endFiscalYear: 2030,
          allocatedBudgetFullLife: 1000,
          submittedPrice: null,
          finalDealPrice: null,
        },
        customFieldValues: {},
      },
    ],
    ijins: [
      {
        line: 2,
        projectCode: 'PRJ-1',
        ijin: {
          documentNumber: '002/IP/2028',
          documentDate: '2028-01-15',
          approvedAmount: 900,
          approver: 'Board',
          documentUrl: 'https://example.test/ijin',
          notes: null,
        },
      },
    ],
  };

  it('creates the project and its ijin record, each with its own audit entry', async () => {
    const { tx, transaction, chains } = transactionWith(
      [
        {
          id: 'project-1',
          code: 'PRJ-1',
          name: 'Core network',
          externalReference: 'DIPA-1',
          owner: 'Network Manager',
          description: 'Replace',
          startFiscalYear: 2028,
          endFiscalYear: 2030,
          allocatedBudgetFullLife: 1000,
          submittedPrice: null,
          finalDealPrice: null,
        },
      ],
      [
        {
          id: 'ijin-1',
          documentNumber: '002/IP/2028',
          documentDate: '2028-01-15',
          approvedAmount: 900,
          approver: 'Board',
          documentUrl: 'https://example.test/ijin',
          notes: null,
        },
      ],
    );

    const created = await writePlanImport(plan, [], USER_ID, REASON);

    expect(created).toBe(1);
    expect(transaction).toHaveBeenCalledTimes(1);
    // Both inserts run through the same transaction executor.
    expect(chains[0]?.values).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'PRJ-1', createdBy: USER_ID, updatedBy: USER_ID }),
    );
    expect(chains[1]?.values).toHaveBeenCalledWith({
      ...plan.ijins[0]?.ijin,
      projectId: 'project-1',
      createdBy: USER_ID,
    });
    expect(mocks.recordAudit).toHaveBeenCalledTimes(2);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'create',
        entityType: 'project',
        entityId: 'project-1',
        reason: REASON,
      }),
    );
    expect(mocks.recordAudit).toHaveBeenCalledWith(tx, {
      actorUserId: USER_ID,
      action: 'create',
      entityType: 'ijin_prinsip',
      entityId: 'ijin-1',
      after: {
        documentNumber: '002/IP/2028',
        documentDate: '2028-01-15',
        approvedAmount: 900,
        approver: 'Board',
        documentUrl: 'https://example.test/ijin',
        notes: null,
      },
      reason: REASON,
    });
  });
});

describe('writePlanImport: project year allocations', () => {
  const plan: PlanImportLoadPlan = {
    dataSet: 'project-year-allocations',
    allocations: [
      {
        line: 2,
        values: {
          projectId: 'project-1',
          annualPlanId: 'annual-1',
          annualProgramId: 'program-1',
          allocationCapex: 300,
          allocationOpex: 120,
          notes: 'Initial',
        },
        customFieldValues: {},
      },
    ],
  };

  it('creates the allocation and audits both parents and the amounts', async () => {
    const { tx, chains } = transactionWith([
      {
        id: 'allocation-1',
        projectId: 'project-1',
        annualPlanId: 'annual-1',
        annualProgramId: 'program-1',
        allocationCapex: 300,
        allocationOpex: 120,
        notes: 'Initial',
      },
    ]);

    const created = await writePlanImport(plan, [], USER_ID, REASON);

    expect(created).toBe(1);
    expect(chains[0]?.values).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 'project-1',
        annualPlanId: 'annual-1',
        annualProgramId: 'program-1',
        createdBy: USER_ID,
        updatedBy: USER_ID,
      }),
    );
    expect(mocks.recordAudit).toHaveBeenCalledWith(tx, {
      actorUserId: USER_ID,
      action: 'create',
      entityType: 'project_year_allocation',
      entityId: 'allocation-1',
      after: {
        projectId: 'project-1',
        annualPlanId: 'annual-1',
        annualProgramId: 'program-1',
        allocationCapex: 300,
        allocationOpex: 120,
        notes: 'Initial',
      },
      reason: REASON,
    });
  });
});

describe('writePlanImport: strategic initiatives', () => {
  const plan: PlanImportLoadPlan = {
    dataSet: 'strategic-initiatives',
    initiatives: [
      {
        line: 2,
        values: {
          planId: 'plan-1',
          code: 'SI-10',
          name: 'Digital service platform',
          owner: 'CIO',
          objective: 'One platform.',
          envelopeCapex: 9_500_000_000,
          envelopeOpex: 3_000_000_000,
          notes: null,
        },
        customFieldValues: {},
      },
    ],
  };

  it('creates the initiative and one audit entry carrying the load reason', async () => {
    const { tx, transaction, chains } = transactionWith([
      {
        id: 'si-10',
        code: 'SI-10',
        name: 'Digital service platform',
        owner: 'CIO',
        objective: 'One platform.',
        envelopeCapex: 9_500_000_000,
        envelopeOpex: 3_000_000_000,
        notes: null,
      },
    ]);

    const created = await writePlanImport(plan, [], USER_ID, REASON);

    expect(created).toBe(1);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(chains[0]?.values).toHaveBeenCalledWith(
      expect.objectContaining({
        planId: 'plan-1',
        code: 'SI-10',
        createdBy: USER_ID,
        updatedBy: USER_ID,
      }),
    );
    expect(mocks.recordAudit).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledWith(tx, {
      actorUserId: USER_ID,
      action: 'create',
      entityType: 'strategic_initiative',
      entityId: 'si-10',
      after: {
        code: 'SI-10',
        name: 'Digital service platform',
        owner: 'CIO',
        objective: 'One platform.',
        envelopeCapex: 9_500_000_000,
        envelopeOpex: 3_000_000_000,
        notes: null,
      },
      reason: REASON,
    });
  });

  it('propagates a failure out of the single transaction', async () => {
    const { transaction } = transactionWith([]);

    await expect(writePlanImport(plan, [], USER_ID, REASON)).rejects.toThrow(
      'failed to create the strategic initiative',
    );
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });
});


describe('writePlanImport: recurring ops', () => {
  const RECURRING_DEFINITION: CustomFieldDefinition = {
    ...DEFINITION,
    entityType: 'recurring_ops_item',
  };
  const RECURRING_CUSTOM: PlanCustomField = {
    ...CUSTOM,
    definition: RECURRING_DEFINITION,
  };
  const plan: PlanImportLoadPlan = {
    dataSet: 'recurring-ops',
    recurringOps: [
      {
        line: 2,
        values: {
          annualPlanId: 'annual-1',
          code: 'RO-2028-001',
          name: 'Leased lines 2028',
          categoryId: 'cat-1',
          owner: 'Head of IT',
          opexBudget: 200_000_000,
          carryInOpex: 40_000_000,
          notes: null,
        },
        customFieldValues: { 'field-1': 'Handed over' },
      },
    ],
  };

  it('creates the item with its custom values and one audit entry', async () => {
    const { tx, transaction, chains } = transactionWith([
      {
        id: 'item-1',
        annualPlanId: 'annual-1',
        code: 'RO-2028-001',
        name: 'Leased lines 2028',
        categoryId: 'cat-1',
        owner: 'Head of IT',
        opexBudget: 200_000_000,
        carryInOpex: 40_000_000,
        notes: null,
      },
    ]);

    const created = await writePlanImport(plan, [RECURRING_CUSTOM], USER_ID, REASON);

    expect(created).toBe(1);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(chains[0]?.values).toHaveBeenCalledWith(
      expect.objectContaining({
        annualPlanId: 'annual-1',
        code: 'RO-2028-001',
        createdBy: USER_ID,
        updatedBy: USER_ID,
      }),
    );
    expect(mocks.saveCustomFieldValues).toHaveBeenCalledWith(tx, {
      entityType: 'recurring_ops_item',
      entityId: 'item-1',
      fields: [RECURRING_DEFINITION],
      values: { 'field-1': 'Handed over' },
      userId: USER_ID,
    });
    expect(mocks.recordAudit).toHaveBeenCalledWith(tx, {
      actorUserId: USER_ID,
      action: 'create',
      entityType: 'recurring_ops_item',
      entityId: 'item-1',
      after: {
        code: 'RO-2028-001',
        name: 'Leased lines 2028',
        categoryId: 'cat-1',
        owner: 'Head of IT',
        opexBudget: 200_000_000,
        carryInOpex: 40_000_000,
        notes: null,
        customFields: { 'Delivery note': 'Handed over' },
      },
      reason: REASON,
    });
  });
});
