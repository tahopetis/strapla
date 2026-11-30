import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Server-action tests for the administrator-managed spend-category list
 * (BR-22, issue #107). They sit at the action boundary: each mutation writes its
 * audit entry in the same transaction, a duplicate name is refused inline, a
 * reorder swaps two sort positions, and deactivation/reactivation keep the row
 * (there is no delete). The database is mocked at the module boundary, like the
 * other server-action tests.
 */

const mocks = vi.hoisted(() => ({
  requireUser: vi.fn(),
  redirect: vi.fn(),
  getDb: vi.fn(),
  recordAudit: vi.fn(),
}));

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/server/auth/session', () => ({ requireUser: mocks.requireUser }));
vi.mock('@/db/client', () => ({ getDb: mocks.getDb }));
vi.mock('@/server/audit', () => ({ recordAudit: mocks.recordAudit }));

import type { FormState } from '@/lib/form-state';
import {
  createSpendCategoryAction,
  deactivateSpendCategoryAction,
  moveSpendCategoryAction,
  reactivateSpendCategoryAction,
  renameSpendCategoryAction,
} from './spend-category-actions';

const INITIAL: FormState = { status: 'idle', attempt: 0 };
const CATEGORY_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const REASON = 'Retire categories without approved spend.';

interface CategoryRow {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

function category(overrides: Partial<CategoryRow> = {}): CategoryRow {
  return {
    id: CATEGORY_ID,
    name: 'Hardware',
    sortOrder: 0,
    isActive: true,
    ...overrides,
  };
}

/** A select builder whose every step chains and which itself resolves to the rows. */
function selectChain(rows: unknown[]) {
  const chain = {
    select: vi.fn(),
    from: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    then: (resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  for (const step of ['select', 'from', 'where', 'orderBy', 'limit'] as const) {
    chain[step].mockReturnValue(chain);
  }
  return chain;
}

function insertChain(rows: unknown[]) {
  const chain = { values: vi.fn(), returning: vi.fn().mockResolvedValue(rows) };
  chain.values.mockReturnValue(chain);
  return chain;
}

/** The write half of a Drizzle update builder; awaiting `where` resolves to the rows. */
function updateChain(rows: unknown[] = []) {
  const chain = {
    set: vi.fn(),
    where: vi.fn(),
    returning: vi.fn().mockResolvedValue(rows),
    then: (resolve: (rows: unknown[]) => unknown, reject?: (error: unknown) => unknown) =>
      Promise.resolve(rows).then(resolve, reject),
  };
  chain.set.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  return chain;
}

/** A transaction executor whose selects answer in call order, plus the write builders. */
function database(selects: unknown[][]) {
  let index = 0;
  const tx = {
    select: vi.fn(() => selectChain(selects[index++] ?? [])),
    insert: vi.fn(),
    update: vi.fn(),
  };
  const db = {
    transaction: vi.fn(async (callback: (executor: typeof tx) => Promise<void>) => callback(tx)),
  };
  return { db, tx };
}

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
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
  mocks.redirect.mockImplementation(() => {
    throw new Error('NEXT_REDIRECT');
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createSpendCategoryAction', () => {
  it('appends the new category after the list and audits it', async () => {
    const { db, tx } = database([[category({ sortOrder: 0 })]]);
    tx.insert.mockReturnValue(
      insertChain([category({ id: 'new-id', name: 'Travel', sortOrder: 1 })]),
    );
    mocks.getDb.mockReturnValue(db);

    await expect(
      createSpendCategoryAction(INITIAL, form({ name: 'Travel' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(tx.insert).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'spend_category_create',
        entityType: 'spend_category',
        entityId: 'new-id',
        after: expect.objectContaining({ name: 'Travel', sortOrder: 1, isActive: true }),
      }),
    );
    expect(mocks.redirect).toHaveBeenCalledWith(
      expect.stringContaining('Spend%20category%20%E2%80%9CTravel%E2%80%9D%20added.'),
    );
  });
});

describe('createSpendCategoryAction — duplicate names', () => {
  it('refuses a duplicate active name inline and writes nothing', async () => {
    const { db, tx } = database([[category({ name: 'Hardware' })]]);
    mocks.getDb.mockReturnValue(db);

    const state = await createSpendCategoryAction(INITIAL, form({ name: 'hardware' }));

    expect(state.status).toBe('error');
    expect(state.message).toBe('A spend category named “hardware” already exists.');
    expect(tx.insert).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
  });

  it('refuses a name held by an inactive category and points at reactivation', async () => {
    const { db, tx } = database([[category({ name: 'Training', isActive: false })]]);
    mocks.getDb.mockReturnValue(db);

    const state = await createSpendCategoryAction(INITIAL, form({ name: 'Training' }));

    expect(state.status).toBe('error');
    expect(state.message).toBe(
      'An inactive spend category already uses the name “Training”. Reactivate it instead.',
    );
    expect(tx.insert).not.toHaveBeenCalled();
  });
});

describe('renameSpendCategoryAction', () => {
  it('renames the row with a reason and audits the before and after', async () => {
    const { db, tx } = database([
      [
        category(),
        category({ id: OTHER_ID, name: 'Software & Licenses', sortOrder: 1 }),
      ],
    ]);
    tx.update.mockReturnValue(updateChain([category({ name: 'Devices' })]));
    mocks.getDb.mockReturnValue(db);

    await expect(
      renameSpendCategoryAction(
        INITIAL,
        form({ id: CATEGORY_ID, name: 'Devices', reason: REASON }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(tx.update).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'spend_category_update',
        entityType: 'spend_category',
        entityId: CATEGORY_ID,
        reason: REASON,
        before: expect.objectContaining({ name: 'Hardware' }),
        after: expect.objectContaining({ name: 'Devices' }),
      }),
    );
    expect(mocks.redirect).toHaveBeenCalledWith(
      expect.stringContaining('Spend%20category%20%E2%80%9CDevices%E2%80%9D%20renamed.'),
    );
  });

  it('refuses a rename onto another category name', async () => {
    const { db, tx } = database([
      [
        category(),
        category({ id: OTHER_ID, name: 'Software & Licenses', sortOrder: 1 }),
      ],
    ]);
    mocks.getDb.mockReturnValue(db);

    const state = await renameSpendCategoryAction(
      INITIAL,
      form({ id: CATEGORY_ID, name: 'Software & Licenses', reason: REASON }),
    );

    expect(state.status).toBe('error');
    expect(state.message).toBe('A spend category named “Software & Licenses” already exists.');
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('requires a reason before touching the database', async () => {
    const { db } = database([]);
    mocks.getDb.mockReturnValue(db);

    const state = await renameSpendCategoryAction(
      INITIAL,
      form({ id: CATEGORY_ID, name: 'Devices', reason: '' }),
    );

    expect(state.status).toBe('invalid');
    expect(state.fieldErrors?.reason).toContain('Reason for change is required.');
    expect(db.transaction).not.toHaveBeenCalled();
  });
});

describe('moveSpendCategoryAction', () => {
  const hardware = category({ sortOrder: 0 });
  const software = category({ id: OTHER_ID, name: 'Software & Licenses', sortOrder: 1 });

  it('swaps the two sort positions and audits the move', async () => {
    const { db, tx } = database([[hardware, software]]);
    const write = updateChain();
    tx.update.mockReturnValue(write);
    mocks.getDb.mockReturnValue(db);

    await expect(
      moveSpendCategoryAction(INITIAL, form({ id: CATEGORY_ID, direction: 'down' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(tx.update).toHaveBeenCalledTimes(2);
    expect(write.set).toHaveBeenNthCalledWith(1, expect.objectContaining({ sortOrder: 1 }));
    expect(write.set).toHaveBeenNthCalledWith(2, expect.objectContaining({ sortOrder: 0 }));
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'spend_category_reorder',
        entityType: 'spend_category',
        entityId: CATEGORY_ID,
        before: expect.objectContaining({ sortOrder: 0, swappedWith: 'Software & Licenses' }),
        after: expect.objectContaining({ sortOrder: 1, swappedWith: 'Software & Licenses' }),
      }),
    );
    expect(mocks.redirect).toHaveBeenCalledWith(
      expect.stringContaining('%E2%80%9CHardware%E2%80%9D%20moved%20down.'),
    );
  });

  it('explains an edge move without writing', async () => {
    const { db, tx } = database([[hardware, software]]);
    mocks.getDb.mockReturnValue(db);

    await expect(
      moveSpendCategoryAction(INITIAL, form({ id: CATEGORY_ID, direction: 'up' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(tx.update).not.toHaveBeenCalled();
    expect(mocks.recordAudit).not.toHaveBeenCalled();
    expect(mocks.redirect).toHaveBeenCalledWith(
      expect.stringContaining('%E2%80%9CHardware%E2%80%9D%20is%20already%20at%20the%20top%20of%20the%20list.'),
    );
  });
});

describe('deactivateSpendCategoryAction', () => {
  it('keeps the row, sets it inactive and audits the change with its reason', async () => {
    const { db, tx } = database([[category({ isActive: true })]]);
    tx.update.mockReturnValue(updateChain([category({ isActive: false })]));
    mocks.getDb.mockReturnValue(db);

    await expect(
      deactivateSpendCategoryAction(
        INITIAL,
        form({ id: CATEGORY_ID, reason: REASON }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(tx.update).toHaveBeenCalledTimes(1);
    expect(mocks.recordAudit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'spend_category_deactivate',
        entityType: 'spend_category',
        entityId: CATEGORY_ID,
        reason: REASON,
        before: expect.objectContaining({ isActive: true }),
        after: expect.objectContaining({ isActive: false }),
      }),
    );
    expect(mocks.redirect).toHaveBeenCalledWith(
      expect.stringContaining('Spend%20category%20%E2%80%9CHardware%E2%80%9D%20deactivated.'),
    );
  });

  it('refuses a category that is already inactive', async () => {
    const { db, tx } = database([[category({ isActive: false })]]);
    mocks.getDb.mockReturnValue(db);

    const state = await deactivateSpendCategoryAction(
      INITIAL,
      form({ id: CATEGORY_ID, reason: REASON }),
    );

    expect(state.status).toBe('error');
    expect(state.message).toBe('That spend category is already inactive.');
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('requires a reason', async () => {
    const { db } = database([]);
    mocks.getDb.mockReturnValue(db);

    const state = await deactivateSpendCategoryAction(
      INITIAL,
      form({ id: CATEGORY_ID, reason: '' }),
    );

    expect(state.status).toBe('invalid');
    expect(state.fieldErrors?.reason).toContain('Reason for change is required.');
    expect(db.transaction).not.toHaveBeenCalled();
  });
});

describe('reactivateSpendCategoryAction', () => {
  it('sets an inactive category active again and audits it', async () => {
    const { db, tx } = database([[category({ isActive: false })]]);
    tx.update.mockReturnValue(updateChain([category({ isActive: true })]));
    mocks.getDb.mockReturnValue(db);

    await expect(
      reactivateSpendCategoryAction(
        INITIAL,
        form({ id: CATEGORY_ID, reason: REASON }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(mocks.recordAudit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        action: 'spend_category_reactivate',
        entityId: CATEGORY_ID,
        reason: REASON,
        before: expect.objectContaining({ isActive: false }),
        after: expect.objectContaining({ isActive: true }),
      }),
    );
    expect(mocks.redirect).toHaveBeenCalledWith(
      expect.stringContaining('Spend%20category%20%E2%80%9CHardware%E2%80%9D%20reactivated.'),
    );
  });

  it('refuses a category that is already active', async () => {
    const { db, tx } = database([[category({ isActive: true })]]);
    mocks.getDb.mockReturnValue(db);

    const state = await reactivateSpendCategoryAction(
      INITIAL,
      form({ id: CATEGORY_ID, reason: REASON }),
    );

    expect(state.status).toBe('error');
    expect(state.message).toBe('That spend category is already active.');
    expect(tx.update).not.toHaveBeenCalled();
  });

  it('refuses an id that no longer exists', async () => {
    const { db } = database([[]]);
    mocks.getDb.mockReturnValue(db);

    const state = await reactivateSpendCategoryAction(
      INITIAL,
      form({ id: CATEGORY_ID, reason: REASON }),
    );

    expect(state.status).toBe('error');
    expect(state.message).toBe('That spend category no longer exists.');
  });
});
