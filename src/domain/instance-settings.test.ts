import { describe, expect, it } from 'vitest';
import { MoneyError } from './money';
import {
  DEFAULT_INSTANCE_SETTINGS,
  InstanceSettingsError,
  currencySymbol,
  formatMoney,
  formatMoneySigned,
  moneyFieldHint,
  normaliseInstanceSettings,
  validateInstanceSettings,
  type InstanceSettings,
} from './instance-settings';

const USD: InstanceSettings = {
  timeZone: 'America/New_York',
  locale: 'en-US',
  currencyCode: 'USD',
  minorUnits: 2,
};

describe('default settings', () => {
  it('are the Indonesian whole-Rupiah values the app shipped with', () => {
    expect(DEFAULT_INSTANCE_SETTINGS).toEqual({
      timeZone: 'Asia/Jakarta',
      locale: 'id-ID',
      currencyCode: 'IDR',
      minorUnits: 0,
    });
  });

  it('render money exactly as before the setting existed', () => {
    expect(formatMoney(0)).toBe('Rp 0');
    expect(formatMoney(1_234_567)).toBe('Rp 1.234.567');
    expect(formatMoney(1_000_000_000)).toBe('Rp 1.000.000.000');
    expect(formatMoneySigned(-100_000_000)).toBe('-Rp 100.000.000');
    expect(formatMoneySigned(0)).toBe('Rp 0');
  });

  it('still describe a money input as whole Rupiah', () => {
    expect(moneyFieldHint()).toBe('Whole Rupiah, digits only (dots are ignored).');
  });
});

describe('configured currency', () => {
  it('formats minor units as major units with the configured decimals', () => {
    expect(formatMoney(1_234_567, USD)).toBe('$12,345.67');
    expect(formatMoney(0, USD)).toBe('$0.00');
    expect(formatMoneySigned(-100_000_000, USD)).toBe('-$1,000,000.00');
  });

  it('derives the symbol from the locale and currency instead of a constant', () => {
    expect(currencySymbol()).toBe('Rp');
    expect(currencySymbol(USD)).toBe('$');
    expect(currencySymbol({ ...USD, locale: 'en-GB' })).toBe('US$');
  });

  it('names the currency in the input hint', () => {
    expect(moneyFieldHint(USD)).toContain('USD');
    expect(moneyFieldHint({ ...USD, minorUnits: 0 })).toBe(
      'Whole USD, digits only (dots are ignored).',
    );
  });

  it('refuses negative or fractional stored amounts', () => {
    expect(() => formatMoney(-1)).toThrow(MoneyError);
    expect(() => formatMoney(1.5)).toThrow(MoneyError);
  });
});

describe('validateInstanceSettings', () => {
  it('accepts the defaults and a non-Indonesian configuration', () => {
    expect(validateInstanceSettings(DEFAULT_INSTANCE_SETTINGS)).toEqual([]);
    expect(validateInstanceSettings(USD)).toEqual([]);
  });

  it('rejects an unknown time zone', () => {
    expect(
      validateInstanceSettings({ ...DEFAULT_INSTANCE_SETTINGS, timeZone: 'Mars/Olympus' }),
    ).toEqual(['"Mars/Olympus" is not a known IANA time zone.']);
  });

  it('rejects an unknown locale', () => {
    expect(
      validateInstanceSettings({ ...DEFAULT_INSTANCE_SETTINGS, locale: 'not a locale!' }),
    ).not.toEqual([]);
  });

  it('rejects a currency that is not a three-letter code', () => {
    expect(
      validateInstanceSettings({ ...DEFAULT_INSTANCE_SETTINGS, currencyCode: 'RUPIAH' }),
    ).toEqual(['The currency must be a three-letter ISO 4217 code.']);
  });

  it('rejects an unknown ISO currency', () => {
    const errors = validateInstanceSettings({ ...DEFAULT_INSTANCE_SETTINGS, currencyCode: 'ZZZ' });
    expect(errors).toEqual(['"ZZZ" is not a known currency.']);
  });

  it('rejects minor units outside 0–3', () => {
    for (const minorUnits of [-1, 4, 1.5]) {
      expect(
        validateInstanceSettings({ ...DEFAULT_INSTANCE_SETTINGS, minorUnits }),
      ).toEqual(['Minor units must be a whole number between 0 and 3.']);
    }
  });
});

describe('normaliseInstanceSettings', () => {
  it('trims values and upper-cases the currency code', () => {
    expect(
      normaliseInstanceSettings({
        timeZone: ' Asia/Tokyo ',
        locale: ' ja-JP ',
        currencyCode: ' jpy ',
        minorUnits: 0,
      }),
    ).toEqual({ timeZone: 'Asia/Tokyo', locale: 'ja-JP', currencyCode: 'JPY', minorUnits: 0 });
  });

  it('throws with every problem instead of writing a broken setting', () => {
    expect(() =>
      normaliseInstanceSettings({
        timeZone: '',
        locale: 'id-ID',
        currencyCode: 'IDR',
        minorUnits: 9,
      }),
    ).toThrow(InstanceSettingsError);
  });
});
