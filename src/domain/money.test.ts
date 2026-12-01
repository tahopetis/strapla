import { describe, expect, it } from 'vitest';
import { InstanceSettingsError, formatMoney, formatMoneySigned } from './instance-settings';
import {
  MoneyError,
  assertRupiah,
  parseRupiah,
  remaining,
  sumRupiah,
  unallocatedBudget,
} from './money';

describe('assertRupiah', () => {
  it('accepts whole non-negative safe integers', () => {
    expect(assertRupiah(0)).toBe(0);
    expect(assertRupiah(1_234_567)).toBe(1_234_567);
  });

  it('rejects negatives, fractions, NaN and unsafe integers', () => {
    expect(() => assertRupiah(-1)).toThrow(MoneyError);
    expect(() => assertRupiah(1.5)).toThrow(MoneyError);
    expect(() => assertRupiah(Number.NaN)).toThrow(MoneyError);
    expect(() => assertRupiah(Number.MAX_SAFE_INTEGER + 1)).toThrow(MoneyError);
  });
});

describe('sumRupiah', () => {
  it('sums safely', () => {
    expect(sumRupiah([1, 2, 3])).toBe(6);
    expect(sumRupiah([])).toBe(0);
  });

  it('rejects an unsafe running total', () => {
    expect(() => sumRupiah([Number.MAX_SAFE_INTEGER, 1])).toThrow(MoneyError);
  });
});

describe('formatMoney', () => {
  it('formats with Indonesian thousands separators', () => {
    expect(formatMoney(0)).toBe('Rp 0');
    expect(formatMoney(1_234_567)).toBe('Rp 1.234.567');
    expect(formatMoney(1_000_000_000)).toBe('Rp 1.000.000.000');
  });
});

describe('formatMoneySigned', () => {
  it('formats negative computed amounts with a leading sign', () => {
    expect(formatMoneySigned(-100_000_000)).toBe('-Rp 100.000.000');
    expect(formatMoneySigned(0)).toBe('Rp 0');
    expect(formatMoneySigned(1_234_567)).toBe('Rp 1.234.567');
  });

  it('rejects unsafe integers', () => {
    expect(() => formatMoneySigned(1.5)).toThrow(InstanceSettingsError);
  });
});

describe('parseRupiah', () => {
  it('parses common input formats', () => {
    expect(parseRupiah('1234567')).toBe(1_234_567);
    expect(parseRupiah('1.234.567')).toBe(1_234_567);
    expect(parseRupiah(' Rp 1 234 567 ')).toBe(1_234_567);
  });

  it('rejects malformed input', () => {
    expect(() => parseRupiah('12,5')).toThrow(MoneyError);
    expect(() => parseRupiah('abc')).toThrow(MoneyError);
    expect(() => parseRupiah('-5')).toThrow(MoneyError);
  });

  it('round-trips with formatRupiah', () => {
    const amount = 987_654_321;
    expect(parseRupiah(formatMoney(amount))).toBe(amount);
  });
});

describe('remaining (INV-6)', () => {
  it('computes allocation plus carry-in minus open commitments minus spend', () => {
    expect(
      remaining({ allocation: 1_000, carryIn: 200, openCommitments: 300, currentYearSpend: 400 }),
    ).toBe(500);
  });

  it('is unchanged when a same-year commitment is settled', () => {
    const before = remaining({ allocation: 1_000, carryIn: 0, openCommitments: 300, currentYearSpend: 0 });
    const after = remaining({ allocation: 1_000, carryIn: 0, openCommitments: 200, currentYearSpend: 100 });
    expect(after).toBe(before);
  });

  it('does not accept negative or unsafe input', () => {
    expect(() =>
      remaining({ allocation: -1, carryIn: 0, openCommitments: 0, currentYearSpend: 0 }),
    ).toThrow(MoneyError);
  });
});

describe('unallocatedBudget (BR-7)', () => {
  it('computes budget plus carry-in minus allocations', () => {
    expect(unallocatedBudget({ budget: 1_000, carryIn: 200, allocated: 400 })).toBe(800);
  });
});
