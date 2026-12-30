import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Server-action tests for the recurring-ops closed-year guard (#97). The
 * annual plan page hides every action when the fiscal year is closed, so a
 * browser can only pin the visible lock; the server refusal is proven here, at
 * the action boundary: a closed-year void comes back as form state with the
 * closed-year message and never opens the write transaction. An open year still
 * voids with the reason recorded in the audit trail.
 */

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  redirect: vi.fn(),
  getDb: vi.fn(),
  recordAudit: vi.fn(),
  readCustomFieldPayloadState: vi.fn(),
  readCustomFieldValues: vi.fn(),
  saveCustomFieldValues: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/server/auth/session', () => ({ requireUser: mocks.requireUser }));
vi.mock('@/db/client', () => ({ getDb: mocks.getDb }));
vi.mock('@/server/audit', () => ({ recordAudit: mocks.recordAudit }));
vi.mock('@/server/custom-fields/form', () => ({
  readCustomFieldPayloadState: mocks.readCustomFieldPayloadState,
}));
vi.mock('@/server/custom-fields/data', () => ({
  readCustomFieldValues: mocks.readCustomFieldValues,
  saveCustomFieldValues: mocks.saveCustomFieldValues,
}));

import { recurringOpsItems } from '@/db/schema';
import type { FormState } from '@/lib/form-state';
import {
  createRecurringOpsAction,
  updateRecurringOpsAction,
  voidRecurringOpsAction,
} from './recurring-actions';

const INITIAL: FormState = { status: 'idle', attempt: 0 };
const ANNUAL_PLAN_ID = '11111111-1111-4111-8111-111111111111';
const ITEM_ID = '22222222-2222-4222-8222-222222222222';
const FISCAL_YEAR = 2027;
const REASON = 'Correction after the FY2027 close';
const CLOSED_REFUSAL = 'This fiscal year is closed and read-only.';

/** The row shape `loadItem` selects, reduced to the fields the guards read. */
function itemContext(annualPlanStatus: 'active' | 'closed') {
  return {
    item: {
      id: ITEM_ID,
      annualPlanId: ANNUAL_PLAN_ID,
      code: 'RO-2027-001',
      name: 'Leased lines 2027',
      categoryId: null,
      owner: null,
      opexBudget: 200_000_000,
      carryInOpex: 40_000_000,
      notes: null,
      voidedAt: null,
      voidedReason: null,
    },
    annualPlan: { id: ANNUAL_PLAN_ID, fiscalYear: FISCAL_YEAR, status: annualPlanStatus },
    strategicPlan: { status: 'active' },
  };
}

function voidedItem() {
  return {
    id: ITEM_ID,
    annualPlanId: ANNUAL_PLAN_ID,
    code: 'RO-2027-001',
    name: 'Leased lines 2027',
    categoryId: null,
    owner: null,
    opexBudget: 200_000_000,
    carryInOpex: 40_000_000,
    notes: null,
    voidedAt: new Date(),
    voidedReason: REASON,
  };
}

/** The read half of a Drizzle select builder: every step chains, `limit` resolves. */
function queryChain(rows: unknown[]) {
  const chain = {
    select: vi.fn(),
    from: vi.fn(),
    innerJoin: vi.fn(),
    where: vi.fn(),
    limit: vi.fn().mockResolvedValue(rows),
  };
  chain.select.mockReturnValue(chain);
  chain.from.mockReturnValue(chain);
  chain.innerJoin.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  return chain;
}

/** A database handle whose select() resolves the given row set. */
function database(rows: unknown[]) {
  const select = vi.fn().mockReturnValue(queryChain(rows));
  const transaction = vi.fn();
  return { select, transaction };
}

/** The write half of a Drizzle update builder; `returning` resolves with the rows. */
function updateChain(rows: unknown[]) {
  const chain = {
    set: vi.fn(),
    where: vi.fn(),
    returning: vi.fn().mockResolvedValue(rows),
  };
  chain.set.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  return chain;
}

function voidForm(overrides: Record<string, string> = {}): FormData {
  const values: Record<string, string> = {
    id: ITEM_ID,
    reason: REASON,
    ...overrides,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.requireUser.mockResolvedValue({
    id: 'user-1',
    email: 'owner@example.test',
    name: 'Owner',
  });
  mocks.recordAudit.mockResolvedValue(undefined);
  mocks.readCustomFieldPayloadState.mockResolvedValue({ fields: [], values: {}, errors: {} });
  mocks.readCustomFieldValues.mockResolvedValue({});
  mocks.saveCustomFieldValues.mockResolvedValue(undefined);
  // A real redirect throws; the action never returns after `finishWith`.
  mocks.redirect.mockImplementation(() => {
    throw new Error('NEXT_REDIRECT');
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('voidRecurringOpsAction closed-year guard', () => {
  it('refuses a void on a closed annual plan before any write', async () => {
    const db = database([itemContext('closed')]);
    mocks.getDb.mockReturnValue(db);

    const state = await voidRecurringOpsAction(INITIAL, voidForm());

    expect(state.status).toBe('error');
    expect(state.message).toBe(CLOSED_REFUSAL);
    // The refused submission keeps what the user entered.
    expect(state.values?.reason).toBe(REASON);
    // No void timestamp/reason is written and no audit entry is recorded.
    expect(db.transaction).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('voids on an open annual plan and records the reason in the audit trail', async () => {
    const db = database([itemContext('active')]);
    const write = updateChain([voidedItem()]);
    const tx = { update: vi.fn().mockReturnValue(write) };
    db.transaction.mockImplementation(
      async (callback: (executor: typeof tx) => Promise<void>) => callback(tx),
    );
    mocks.getDb.mockReturnValue(db);

    await expect(voidRecurringOpsAction(INITIAL, voidForm())).rejects.toThrow('NEXT_REDIRECT');

    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(write.set).toHaveBeenCalledWith(
      expect.objectContaining({ voidedAt: expect.any(Date), voidedReason: REASON }),
    );
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'void',
        entityType: 'recurring_ops_item',
        entityId: ITEM_ID,
        reason: REASON,
      }),
    );
    const target = new URL(String(mocks.redirect.mock.calls[0]?.[0]), 'http://strapla.test');
    expect(target.pathname).toBe(`/plan/annual/${ANNUAL_PLAN_ID}`);
    expect(target.searchParams.get('tab')).toBe('recurring-ops');
  });
});


function createForm(overrides: Record<string, string> = {}): FormData {
  const values: Record<string, string> = {
    annualPlanId: ANNUAL_PLAN_ID,
    code: 'RO-2027-002',
    name: 'Leased lines 2027',
    categoryId: '',
    owner: '',
    opexBudget: '250000000',
    carryInOpex: '',
    notes: '',
    ...overrides,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

function updateForm(overrides: Record<string, string> = {}): FormData {
  const values: Record<string, string> = {
    id: ITEM_ID,
    code: 'RO-2027-001',
    name: 'Leased lines 2027 (revised)',
    categoryId: '',
    owner: '',
    opexBudget: '250000000',
    carryInOpex: '0',
    notes: '',
    reason: 'Correct the code.',
    ...overrides,
  };
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

function activePlanContext() {
  return {
    annualPlan: { id: ANNUAL_PLAN_ID, fiscalYear: FISCAL_YEAR, status: 'active' },
    strategicPlan: { status: 'active' },
  };
}

describe('recurring ops code uniqueness', () => {
  it('refuses creating an item whose code is already used in the annual plan', async () => {
    const db = database([activePlanContext()]);
    const tx = { select: vi.fn().mockReturnValue(queryChain([{ id: 'other-item' }])) };
    db.transaction.mockImplementation(
      async (callback: (executor: typeof tx) => Promise<void>) => callback(tx),
    );
    mocks.getDb.mockReturnValue(db);

    const state = await createRecurringOpsAction(INITIAL, createForm());

    expect(state.status).toBe('error');
    expect(state.message).toBe(
      `Recurring ops code RO-2027-002 is already used in FY${FISCAL_YEAR}.`,
    );
    expect(tx).not.toHaveProperty('insert');
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('creates the item with its code and records the code in the audit snapshot', async () => {
    const db = database([activePlanContext()]);
    const insert = vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([
          {
            ...itemContext('active').item,
            code: 'RO-2027-002',
            name: 'New leased line',
            opexBudget: 250_000_000,
            carryInOpex: 0,
          },
        ]),
      }),
    });
    const tx = {
      select: vi.fn().mockReturnValue(queryChain([])),
      insert,
    };
    db.transaction.mockImplementation(
      async (callback: (executor: typeof tx) => Promise<void>) => callback(tx),
    );
    mocks.getDb.mockReturnValue(db);

    await expect(
      createRecurringOpsAction(
        INITIAL,
        createForm({
          code: 'RO-2027-002',
          name: 'New leased line',
          returnTo: `/plan/annual/${ANNUAL_PLAN_ID}?tab=recurring-ops&recurring-ops.q=lease&recurring-ops.page=3`,
        }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    const target = new URL(String(mocks.redirect.mock.calls[0]?.[0]), 'http://strapla.test');
    expect(target.pathname).toBe(`/plan/annual/${ANNUAL_PLAN_ID}`);
    expect(target.searchParams.get('tab')).toBe('recurring-ops');
    expect(target.searchParams.get('recurring-ops.q')).toBe('lease');
    expect(target.searchParams.get('recurring-ops.page')).toBe('3');
    expect(target.searchParams.get('message')).toBe('Recurring ops item “New leased line” created.');

    expect(insert).toHaveBeenCalledWith(recurringOpsItems);
    expect(insert.mock.results[0]?.value.values).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'RO-2027-002', createdBy: 'user-1', updatedBy: 'user-1' }),
    );
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'create',
        entityType: 'recurring_ops_item',
        after: expect.objectContaining({ code: 'RO-2027-002', name: 'New leased line' }),
      }),
    );
  });

  it('refuses updating an item to a code used by another item in the plan', async () => {
    const db = database([itemContext('active')]);
    const tx = { select: vi.fn().mockReturnValue(queryChain([{ id: 'other-item' }])) };
    db.transaction.mockImplementation(
      async (callback: (executor: typeof tx) => Promise<void>) => callback(tx),
    );
    mocks.getDb.mockReturnValue(db);

    const state = await updateRecurringOpsAction(INITIAL, updateForm({ code: 'RO-2027-002' }));

    expect(state.status).toBe('error');
    expect(state.message).toBe(
      `Recurring ops code RO-2027-002 is already used in FY${FISCAL_YEAR}.`,
    );
    expect(tx).not.toHaveProperty('update');
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
