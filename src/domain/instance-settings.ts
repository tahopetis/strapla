/**
 * Instance presentation settings (issue #131): the time zone dates are shown
 * in, and the currency money is stored and shown in.
 *
 * A self-hosted Strapla instance must not require editing source to leave the
 * Indonesian default behind. The values live in the `instance_settings` table
 * (one row, optional: a fresh installation falls back to these defaults), but
 * every rule and every formatter is framework-free and lives here so the UI,
 * the server and the tests read the same thing.
 *
 * Money is stored as a safe integer in the currency's **minor unit** and the
 * display divides by `10 ** minorUnits`. The default `minorUnits = 0` with IDR
 * keeps every integer written before this change exactly valid: whole Rupiah.
 */

export interface InstanceSettings {
  /** IANA time zone, for example `Asia/Jakarta`. */
  timeZone: string;
  /** Number locale used for grouping and the currency symbol, for example `id-ID`. */
  locale: string;
  /** ISO 4217 code, for example `IDR`. */
  currencyCode: string;
  /** Decimal places of the currency (0–3); IDR is 0, USD is 2. */
  minorUnits: number;
}

/**
 * The defaults an installation runs on until an administrator changes them.
 * These are also the values the schema defaults hold, so the two can never
 * disagree; the formatter tests pin the exact output they produce.
 */
export const DEFAULT_INSTANCE_SETTINGS: InstanceSettings = {
  timeZone: 'Asia/Jakarta',
  locale: 'id-ID',
  currencyCode: 'IDR',
  minorUnits: 0,
};

/** The values a settings submission can carry, after trimming. */
export interface InstanceSettingsInput {
  timeZone: string;
  locale: string;
  currencyCode: string;
  minorUnits: number;
}

export class InstanceSettingsError extends Error {}

/** Trim and canonicalise a submission; throws on anything unusable. */
export function normaliseInstanceSettings(
  input: InstanceSettingsInput,
): InstanceSettings {
  const settings: InstanceSettings = {
    timeZone: input.timeZone.trim(),
    locale: input.locale.trim(),
    currencyCode: input.currencyCode.trim().toUpperCase(),
    minorUnits: input.minorUnits,
  };
  const errors = validateInstanceSettings(settings);
  if (errors.length > 0) throw new InstanceSettingsError(errors.join(' '));
  return settings;
}

/**
 * The list of problems with a submission, empty when it is usable. Every rule
 * asks the runtime itself (`Intl`) instead of shipping an allowlist: an IANA
 * zone or ISO 4217 code the host's ICU does not know is refused here, before it
 * can reach the database and make every page throw.
 */
export function validateInstanceSettings(input: InstanceSettingsInput): string[] {
  const errors: string[] = [];

  if (input.timeZone.trim() === '') {
    errors.push('A time zone is required.');
  } else {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone.trim() });
    } catch {
      errors.push(`"${input.timeZone}" is not a known IANA time zone.`);
    }
  }

  if (input.locale.trim() === '') {
    errors.push('A number locale is required.');
  } else {
    try {
      Intl.getCanonicalLocales(input.locale.trim());
      new Intl.NumberFormat(input.locale.trim());
    } catch {
      errors.push(`"${input.locale}" is not a known locale.`);
    }
  }

  const currency = input.currencyCode.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) {
    errors.push('The currency must be a three-letter ISO 4217 code.');
  } else if (!knownCurrencies().has(currency)) {
    errors.push(`"${currency}" is not a known currency.`);
  }

  if (
    !Number.isInteger(input.minorUnits) ||
    input.minorUnits < 0 ||
    input.minorUnits > 3
  ) {
    errors.push('Minor units must be a whole number between 0 and 3.');
  }

  return errors;
}

/**
 * The ISO 4217 codes this runtime knows. `Intl` happily formats a made-up
 * three-letter code (`ZZZ`), so membership is checked against the runtime's
 * own catalogue rather than a hand-maintained list.
 */
let currencyCatalogue: ReadonlySet<string> | undefined;
function knownCurrencies(): ReadonlySet<string> {
  currencyCatalogue ??= new Set(Intl.supportedValuesOf('currency'));
  return currencyCatalogue;
}

/** The symbol the configured locale uses for the configured currency. */
export function currencySymbol(settings: InstanceSettings = DEFAULT_INSTANCE_SETTINGS): string {
  const parts = new Intl.NumberFormat(settings.locale, {
    style: 'currency',
    currency: settings.currencyCode,
    currencyDisplay: 'symbol',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).formatToParts(0);
  return parts.find((part) => part.type === 'currency')?.value ?? settings.currencyCode;
}

/** `Intl` separates the symbol from the number with a no-break space; normalize it. */
function plainSpaces(value: string): string {
  return value.replace(/[\u00a0\u202f\u2009]/g, ' ');
}

/**
 * Format a stored minor-unit amount for display, for example `Rp 1.234.567`
 * under the defaults and `$12,345.67` under `USD`/`en-US`/2. Grouping and the
 * symbol come from the configured locale, so changing the settings is enough.
 */
export function formatMoney(
  value: number,
  settings: InstanceSettings = DEFAULT_INSTANCE_SETTINGS,
): string {
  assertSafeAmount(value);
  return plainSpaces(new Intl.NumberFormat(settings.locale, moneyFormatOptions(settings)).format(scale(value, settings)));
}

/** Format an amount that may be negative (a computed over-allocation, a revision delta). */
export function formatMoneySigned(
  value: number,
  settings: InstanceSettings = DEFAULT_INSTANCE_SETTINGS,
): string {
  if (!Number.isSafeInteger(value)) {
    throw new InstanceSettingsError(`amount must be a safe integer (got ${value})`);
  }
  return plainSpaces(new Intl.NumberFormat(settings.locale, moneyFormatOptions(settings)).format(value / 10 ** settings.minorUnits));
}

function moneyFormatOptions(settings: InstanceSettings): Intl.NumberFormatOptions {
  return {
    style: 'currency',
    currency: settings.currencyCode,
    minimumFractionDigits: settings.minorUnits,
    maximumFractionDigits: settings.minorUnits,
  };
}

function scale(value: number, settings: InstanceSettings): number {
  return value / 10 ** settings.minorUnits;
}

function assertSafeAmount(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new InstanceSettingsError(
      `amount must be a non-negative safe integer in minor units (got ${value})`,
    );
  }
}

/**
 * The hint shown beside a money input. The input keeps taking a digit string in
 * the currency's minor unit — the same contract the stored integers have — so
 * the wording names what the owner is typing instead of the old fixed "whole
 * Rupiah".
 */
export function moneyFieldHint(settings: InstanceSettings = DEFAULT_INSTANCE_SETTINGS): string {
  if (settings.minorUnits === 0 && settings.currencyCode === 'IDR') {
    return 'Whole Rupiah, digits only (dots are ignored).';
  }
  if (settings.minorUnits === 0) {
    return `Whole ${settings.currencyCode}, digits only (dots are ignored).`;
  }
  const unit = settings.minorUnits === 1 ? 'tenth' : settings.minorUnits === 2 ? 'cent' : 'tenth of a cent';
  return `Amount in ${settings.currencyCode} minor units (the smallest unit is one ${unit}); digits only.`;
}
