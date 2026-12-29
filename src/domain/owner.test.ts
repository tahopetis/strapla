import { describe, expect, it } from 'vitest';
import {
  canonicalOwnerSpellings,
  normaliseOwnerSuggestions,
  normaliseOwnerValue,
  ownerDisplayName,
  ownerGroupKey,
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

describe('ownerGroupKey and canonicalOwnerSpellings', () => {
  it('groups trimmed owners case-insensitively and picks the most frequent spelling deterministically', () => {
    expect(ownerGroupKey('  Head of IT ')).toBe('head of it');
    expect(ownerGroupKey('   ')).toBe('');
    expect(ownerGroupKey(null)).toBe('');
    const canonical = canonicalOwnerSpellings(['head of it', 'Head of IT', 'Head of IT']);
    expect(canonical.get('head of it')).toBe('Head of IT');
  });
});

describe('normaliseOwnerValue', () => {
  it('trims to null for blank and flags a value over 160 characters', () => {
    expect(normaliseOwnerValue('  Division A  ')).toEqual({ value: 'Division A', tooLong: false });
    expect(normaliseOwnerValue('   ')).toEqual({ value: null, tooLong: false });
    expect(normaliseOwnerValue('x'.repeat(161))).toEqual({
      value: 'x'.repeat(161),
      tooLong: true,
    });
  });
});
