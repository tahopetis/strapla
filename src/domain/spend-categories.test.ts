import { describe, expect, it } from 'vitest';
import {
  spendCategoryConflictMessage,
  spendCategoryMoveNeighbour,
  spendCategoryUsageLabel,
  nextSpendCategorySortOrder,
} from './spend-categories';

describe('spendCategoryConflictMessage', () => {
  it('refuses a duplicate active name, case-insensitively', () => {
    expect(
      spendCategoryConflictMessage('hardware', [
        { name: 'Hardware', isActive: true },
        { name: 'Software & Licenses', isActive: true },
      ]),
    ).toBe('A spend category named “hardware” already exists.');
  });

  it('names the inactive category that still holds the name', () => {
    expect(
      spendCategoryConflictMessage('Training', [
        { name: 'Training', isActive: false },
      ]),
    ).toBe('An inactive spend category already uses the name “Training”. Reactivate it instead.');
  });

  it('returns null when the name is free', () => {
    expect(
      spendCategoryConflictMessage('Travel', [{ name: 'Hardware', isActive: true }]),
    ).toBeNull();
    expect(spendCategoryConflictMessage('Travel', [])).toBeNull();
  });
});

describe('spendCategoryMoveNeighbour', () => {
  const ordered = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('returns the row above or below in the list order', () => {
    expect(spendCategoryMoveNeighbour(ordered, 'b', 'up')).toBe('a');
    expect(spendCategoryMoveNeighbour(ordered, 'b', 'down')).toBe('c');
  });

  it('returns null at the edges and for an unknown row', () => {
    expect(spendCategoryMoveNeighbour(ordered, 'a', 'up')).toBeNull();
    expect(spendCategoryMoveNeighbour(ordered, 'c', 'down')).toBeNull();
    expect(spendCategoryMoveNeighbour(ordered, 'missing', 'up')).toBeNull();
  });
});

describe('spendCategoryUsageLabel', () => {
  it('says an unused category is not used yet', () => {
    expect(spendCategoryUsageLabel(0, 0)).toBe('Not used yet');
  });

  it('lists only the record kinds that reference the category', () => {
    expect(spendCategoryUsageLabel(1, 0)).toBe('1 spend entry');
    expect(spendCategoryUsageLabel(0, 1)).toBe('1 recurring ops item');
    expect(spendCategoryUsageLabel(3, 2)).toBe('3 spend entries · 2 recurring ops items');
  });
});

describe('nextSpendCategorySortOrder', () => {
  it('appends after the highest sort order, starting at zero', () => {
    expect(nextSpendCategorySortOrder([])).toBe(0);
    expect(nextSpendCategorySortOrder([{ sortOrder: 0 }, { sortOrder: 1 }])).toBe(2);
    expect(nextSpendCategorySortOrder([{ sortOrder: 0 }, { sortOrder: 5 }])).toBe(6);
  });
});
