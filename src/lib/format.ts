/**
 * Display formatting shared by the UI and reports.
 *
 * Storage is UTC; the display time zone is the instance setting (issue #131),
 * defaulting to the value the app shipped with. Callers on the server load the
 * settings once per request and pass `settings.timeZone`; the defaults keep the
 * pure formatters usable in tests and in headless tooling.
 */

import { DEFAULT_INSTANCE_SETTINGS } from '@/domain/instance-settings';

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function dateFormatterFor(timeZone: string, withTime: boolean): Intl.DateTimeFormat {
  const key = `${timeZone}::${withTime ? 'datetime' : 'date'}`;
  const cached = dateFormatters.get(key);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
  });
  dateFormatters.set(key, formatter);
  return formatter;
}

export function formatDate(
  value: Date | string,
  timeZone: string = DEFAULT_INSTANCE_SETTINGS.timeZone,
): string {
  return dateFormatterFor(timeZone, false).format(typeof value === 'string' ? new Date(value) : value);
}

export function formatDateTime(
  value: Date | string,
  timeZone: string = DEFAULT_INSTANCE_SETTINGS.timeZone,
): string {
  return dateFormatterFor(timeZone, true).format(typeof value === 'string' ? new Date(value) : value);
}

/** ISO date input value (YYYY-MM-DD) for a Date, in the configured time zone. */
export function toDateInputValue(
  value: Date | string,
  timeZone: string = DEFAULT_INSTANCE_SETTINGS.timeZone,
): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  const parts = dateFormatterFor(timeZone, false).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * Header build label for `STRAPLA_VERSION`, which carries a release tag
 * (`v0.5.0`) or a branch name (`main`). Version-like values are normalised to a
 * single `v` prefix so a tag build never renders `vv0.5.0`; branch names are
 * shown as they are.
 */
export function formatBuildVersion(version: string): string {
  const trimmed = version.trim();
  if (!trimmed) return 'dev';
  const withoutPrefix = trimmed.replace(/^v+/, '');
  return /^\d+(\.\d+)*$/.test(withoutPrefix) ? `v${withoutPrefix}` : trimmed;
}
