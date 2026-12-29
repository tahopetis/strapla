import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getDb: vi.fn(),
}));

vi.mock('@/db/client', () => ({ getDb: mocks.getDb }));

import { listOwnerSuggestions } from './owner-queries';

const PLAN_ID = '11111111-1111-4111-8111-111111111111';

/** A select builder whose every clause chains and whose result resolves the queued rows. */
function readChain(rows: unknown[], clauses: unknown[] = []) {
  const chain = {
    from: vi.fn(() => chain),
    innerJoin: vi.fn(() => chain),
    where: vi.fn((condition: unknown) => {
      clauses.push(condition);
      return chain;
    }),
    then: (
      onFulfilled: (value: unknown[]) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => Promise.resolve(rows).then(onFulfilled, onRejected),
  };
  return chain;
}

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('listOwnerSuggestions', () => {
  it('collects live owners across the four record types of the plan, normalised', async () => {
    const clauses: unknown[] = [];
    const chains = [
      readChain([{ owner: '  Head of IT  ' }, { owner: null }, { owner: '' }], clauses),
      readChain([{ owner: 'head of it' }, { owner: 'Network Manager' }], clauses),
      readChain([{ owner: 'IT Infrastructure Lead' }, { owner: 'Network Manager' }], clauses),
      readChain([{ owner: '  Head of IT' }, { owner: 'Service Owner' }], clauses),
    ];
    const select = vi.fn();
    for (const chain of chains) select.mockReturnValueOnce(chain);
    mocks.getDb.mockReturnValue({ select });

    const suggestions = await listOwnerSuggestions(PLAN_ID);

    expect(suggestions).toEqual([
      'Head of IT',
      'IT Infrastructure Lead',
      'Network Manager',
      'Service Owner',
    ]);
    // One query per record type, each scoped with its plan/live predicate.
    expect(select).toHaveBeenCalledTimes(4);
    expect(clauses).toHaveLength(4);
    for (const chain of chains) expect(chain.where).toHaveBeenCalledTimes(1);
    expect(chains[0]?.from).toHaveBeenCalledTimes(1);
    expect(chains[1]?.innerJoin).toHaveBeenCalledTimes(1);
    expect(chains[2]?.innerJoin).toHaveBeenCalledTimes(2);
    expect(chains[3]?.innerJoin).toHaveBeenCalledTimes(1);
  });

  it('returns an empty list when the plan has no owner values yet', async () => {
    const select = vi.fn();
    for (let index = 0; index < 4; index += 1) {
      select.mockReturnValueOnce(readChain([{ owner: null }]));
    }
    mocks.getDb.mockReturnValue({ select });

    await expect(listOwnerSuggestions(PLAN_ID)).resolves.toEqual([]);
  });
});
