import { describe, expect, it } from 'vitest';
import { currencyDescription } from './report-export';

describe('currencyDescription', () => {
  it('keeps the original wording for whole Rupiah', () => {
    expect(currencyDescription()).toBe('IDR, whole Rupiah (raw numbers in cells)');
  });

  it('names the configured currency and its minor unit', () => {
    expect(
      currencyDescription({
        timeZone: 'America/New_York',
        locale: 'en-US',
        currencyCode: 'USD',
        minorUnits: 2,
      }),
    ).toBe('USD, 2 decimal places (raw numbers are minor units)');
  });

  it('describes a whole-unit non-Rupiah currency without decimals', () => {
    expect(
      currencyDescription({
        timeZone: 'Asia/Tokyo',
        locale: 'ja-JP',
        currencyCode: 'JPY',
        minorUnits: 0,
      }),
    ).toBe('JPY, whole units (raw numbers are minor units)');
  });
});
