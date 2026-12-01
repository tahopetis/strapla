/**
 * Money primitives. Every monetary value in Strapla is a safe integer in the
 * currency's minor unit (whole Rupiah under the default settings, cents under a
 * two-decimal currency). This module is framework-free and is the only place
 * allowed to do money arithmetic — see ADR-0003 and docs/data-model.md.
 *
 * Presentation is not here: time zone and currency come from instance settings
 * (#131), and the formatters live in `src/domain/instance-settings.ts`.
 */

export type Money = number;

/** The previous name of `Money`, kept for the arithmetic call sites. */
export type Rupiah = Money;

export class MoneyError extends Error {}

export function assertRupiah(value: number, label = 'amount'): Money {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} must be a safe integer (got ${value})`);
  }
  if (value < 0) {
    throw new MoneyError(`${label} must not be negative (got ${value})`);
  }
  return value;
}

/** Sum a list of amounts, rejecting unsafe or negative input. */
export function sumRupiah(values: readonly Money[]): Money {
  let total = 0;
  for (const value of values) {
    total += assertRupiah(value);
    assertRupiah(total, 'total');
  }
  return total;
}

/**
 * Parse a typed amount into its smallest-unit integer: digits only, with the
 * grouping dots and spaces (and a leading Rupiah marker) ignored. The value is
 * interpreted in the configured currency's minor unit, which is why the rules
 * here stay currency-neutral.
 */
export function parseRupiah(input: string): Money {
  const cleaned = input
    .trim()
    .replace(/^rp\.?\s*/i, '')
    .replace(/[\s.]/g, '');
  if (!/^\d+$/.test(cleaned)) {
    throw new MoneyError(`not a valid amount: ${input}`);
  }
  return assertRupiah(Number.parseInt(cleaned, 10));
}

/** Remaining budget per component (ADR-0003 §3, INV-6). */
export function remaining(input: {
  allocation: Rupiah;
  carryIn: Rupiah;
  openCommitments: Rupiah;
  currentYearSpend: Rupiah;
}): Rupiah {
  const value =
    assertRupiah(input.allocation) +
    assertRupiah(input.carryIn) -
    assertRupiah(input.openCommitments) -
    assertRupiah(input.currentYearSpend);
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError('remaining is outside the safe integer range');
  }
  return value;
}

/** Program unallocated budget per component (charter BR-7). */
export function unallocatedBudget(input: {
  budget: Rupiah;
  carryIn: Rupiah;
  allocated: Rupiah;
}): Rupiah {
  return (
    assertRupiah(input.budget) + assertRupiah(input.carryIn) - assertRupiah(input.allocated)
  );
}
