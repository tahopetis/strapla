import { describe, expect, it } from 'vitest';
import {
  normaliseOwnerSuggestions,
  ownerDisplayName,
  UNASSIGNED_OWNER_LABEL,
} from './owner';

describe('ownerDisplayName', () => {
  it('shows a trimmed owner and reads a blank owner as Unassigned', () => {
    expect(ownerDisplayName('Head of IT')).toBe('Head of IT');
    expect(ownerDisplayName('  Head of IT  ')).toBe('Head of IT');
    expect(ownerDisplayName(null)).toBe(UNASSIGNED_OWNER_LABEL);
    expect(ownerDisplayName(undefined)).toBe(UNASSIGNED_OWNER_LABEL);
    expect(ownerDisplayName('')).toBe(UNASSIGNED_OWNER_LABEL);
    expect(ownerDisplayName('   ')).toBe(UNASSIGNED_OWNER_LABEL);
  });
});

describe('normaliseOwnerSuggestions', () => {
  it('trims, drops blanks, dedupes case-insensitively and sorts deterministically', () => {
    expect(
      normaliseOwnerSuggestions([
        '  Network Manager  ',
        null,
        '',
        '   ',
        'Head of IT',
        'head of it',
        'IT Infrastructure Lead',
      ]),
    ).toEqual(['Head of IT', 'IT Infrastructure Lead', 'Network Manager']);
  });

  it('does not depend on the input order or which casing appears first', () => {
    const first = normaliseOwnerSuggestions(['head of it', 'Head of IT']);
    const second = normaliseOwnerSuggestions(['Head of IT', 'head of it']);
    expect(first).toEqual(['Head of IT']);
    expect(second).toEqual(first);
  });

  it('returns an empty list when no owner is recorded', () => {
    expect(normaliseOwnerSuggestions([])).toEqual([]);
    expect(normaliseOwnerSuggestions([null, ' ', undefined])).toEqual([]);
  });
});
