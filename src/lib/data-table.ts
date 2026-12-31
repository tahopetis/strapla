/**
 * Pure rules for the shared data-table shell (#174).
 *
 * The URL carries one namespaced slice per table — `<tableKey>.q`,
 * `<tableKey>.<filter>`, `<tableKey>.page` and `<tableKey>.size` — so several
 * tables can live on one page and back/forward restores each independently.
 * Filtering, pagination and automatic dropdown derivation are pure functions so
 * the client shell and the unit suite share one definition.
 */

export const DEFAULT_TABLE_PAGE_SIZE = 25;
export const TABLE_PAGE_SIZES = [10, 25, 50, 100] as const;
export type TablePageSize = (typeof TABLE_PAGE_SIZES)[number];

export interface TableState {
  q: string;
  filters: Record<string, string>;
  page: number;
  size: TablePageSize;
}

export interface TableFilterDefinition {
  key: string;
  label: string;
  options: readonly string[];
  /** Present for auto-derived column filters; the DOM shell reads this column. */
  columnIndex?: number;
}

export interface TableRowLike {
  searchText: string;
  filterValues?: Record<string, string>;
}

export interface TablePage<T> {
  rows: T[];
  page: number;
  totalPages: number;
  /** 1-based first visible row, or 0 when there are no rows. */
  from: number;
  /** 1-based last visible row, or 0 when there are no rows. */
  to: number;
  total: number;
}

export function tableParam(tableKey: string, suffix: string): string {
  return `${tableKey}.${suffix}`;
}

/** Collapses whitespace and trims, matching the text a user sees on one line. */
export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** Picks a unique filter key, suffixing `-2`, `-3`, ... when a key is already used. */
export function uniqueFilterKey(base: string, used: ReadonlySet<string>): string {
  let key = base;
  let suffix = 2;
  while (used.has(key)) {
    key = `${base}-${suffix}`;
    suffix += 1;
  }
  return key;
}

function parsePositiveInt(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) return undefined;
  return value;
}

function normalisePageSize(raw: string | null): TablePageSize {
  const value = Number(raw);
  return (TABLE_PAGE_SIZES as readonly number[]).includes(value)
    ? (value as TablePageSize)
    : DEFAULT_TABLE_PAGE_SIZE;
}

export function readTableState(
  params: URLSearchParams,
  tableKey: string,
  filterKeys: readonly string[],
): TableState {
  const filters: Record<string, string> = {};
  for (const key of filterKeys) {
    const value = params.get(tableParam(tableKey, key));
    if (value) filters[key] = value;
  }
  return {
    q: params.get(tableParam(tableKey, 'q')) ?? '',
    filters,
    page: parsePositiveInt(params.get(tableParam(tableKey, 'page'))) ?? 1,
    size: normalisePageSize(params.get(tableParam(tableKey, 'size'))),
  };
}

export function writeTableState(
  params: URLSearchParams,
  tableKey: string,
  state: TableState,
  filterKeys: readonly string[],
): URLSearchParams {
  const next = new URLSearchParams(params);
  if (state.q) next.set(tableParam(tableKey, 'q'), state.q);
  else next.delete(tableParam(tableKey, 'q'));
  for (const key of filterKeys) {
    const value = state.filters[key];
    if (value) next.set(tableParam(tableKey, key), value);
    else next.delete(tableParam(tableKey, key));
  }
  if (state.page > 1) next.set(tableParam(tableKey, 'page'), String(state.page));
  else next.delete(tableParam(tableKey, 'page'));
  if (state.size !== DEFAULT_TABLE_PAGE_SIZE) {
    next.set(tableParam(tableKey, 'size'), String(state.size));
  } else {
    next.delete(tableParam(tableKey, 'size'));
  }
  return next;
}

export function filterTableRows<T extends TableRowLike>(
  rows: readonly T[],
  state: Pick<TableState, 'q' | 'filters'>,
  filterDefinitions: readonly TableFilterDefinition[] = [],
): T[] {
  const needle = state.q.trim().toLowerCase();
  const active = Object.entries(state.filters).filter(([, value]) => value.length > 0);
  const known = new Set(filterDefinitions.map((filter) => filter.key));
  const activeKnown = active.filter(([key]) => known.size === 0 || known.has(key));
  return rows.filter((row) => {
    if (needle && !row.searchText.toLowerCase().includes(needle)) return false;
    for (const [key, value] of activeKnown) {
      if (row.filterValues?.[key] !== value) return false;
    }
    return true;
  });
}

export function paginateTableRows<T>(
  rows: readonly T[],
  page: number,
  size: TablePageSize,
): TablePage<T> {
  const total = rows.length;
  if (total === 0) {
    return { rows: [], page: 1, totalPages: 1, from: 0, to: 0, total: 0 };
  }
  const totalPages = Math.ceil(total / size);
  const safePage = Math.min(Math.max(1, Math.floor(page) || 1), totalPages);
  const start = (safePage - 1) * size;
  const pageRows = rows.slice(start, start + size);
  return {
    rows: pageRows,
    page: safePage,
    totalPages,
    from: start + 1,
    to: start + pageRows.length,
    total,
  };
}

export type PageWindowEntry = number | 'ellipsis';

export function pageWindow(page: number, totalPages: number): PageWindowEntry[] {
  if (totalPages <= 0) return [];
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  const wanted = new Set<number>([1, totalPages, page - 1, page, page + 1]);
  if (page <= 2) wanted.add(2);
  if (page >= totalPages - 1) wanted.add(totalPages - 1);
  const pages = [...wanted].filter((value) => value >= 1 && value <= totalPages).sort((a, b) => a - b);
  const entries: PageWindowEntry[] = [];
  for (let index = 0; index < pages.length; index += 1) {
    const current = pages[index]!;
    const previous = pages[index - 1];
    if (previous !== undefined && current - previous > 1) entries.push('ellipsis');
    entries.push(current);
  }
  return entries;
}

export function slugifyColumn(label: string): string {
  const slug = label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'filter';
}

const MONEY_HEADER =
  /budget|amount|allocated|unallocated|available|carry|spend|committed|remaining|price|cost|total|delta|revision|envelope|headroom|approved|deal|paid|balance|reserve/i;
const FREE_TEXT_HEADER = /^(reason|notes?|description|before \/ after)$/i;
const ACTION_HEADER = /^actions?$/i;
const CURRENCY_VALUE = /\b(?:Rp|IDR|USD|EUR)\b|[$€£]/i;
const GROUPED_NUMBER_VALUE = /^-?\(?\d{1,3}(?:[.,]\d{3})+(?:[.,]\d+)?\)?$/;
const DATE_VALUE =
  /^(?:\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}-\d{2}-\d{2}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})(?:[,\s]+\d{1,2}[:.]\d{2}(?::\d{2})?)?$/;

function isCategoricalFilter(label: string, values: readonly string[]): boolean {
  if (MONEY_HEADER.test(label) || FREE_TEXT_HEADER.test(label) || ACTION_HEADER.test(label)) {
    return false;
  }
  if (values.some((value) => CURRENCY_VALUE.test(value) || GROUPED_NUMBER_VALUE.test(value))) {
    return false;
  }
  if (values.some((value) => DATE_VALUE.test(value))) return false;
  if (values.some((value) => value.length > 80)) return false;
  const averageLength = values.reduce((sum, value) => sum + value.length, 0) / values.length;
  return averageLength <= 45;
}

export interface AutoFilterConfig {
  exclude?: readonly string[];
  rename?: Readonly<Record<string, string>>;
}

export interface FilterColumnSample {
  label: string;
  values: readonly string[];
}

/**
 * Auto-derives dropdowns from a table's columns: low-cardinality, short,
 * categorical string columns only (≤ 20 distinct non-blank values). Column
 * values that look like money, dates or long free text are left to the quick
 * search box, and action/blank headers are never filters.
 */
export function deriveAutoFilters(
  columns: readonly FilterColumnSample[],
  config: AutoFilterConfig = {},
): TableFilterDefinition[] {
  const excluded = new Set((config.exclude ?? []).map((label) => label.trim().toLowerCase()));
  const usedKeys = new Set<string>();
  const filters: TableFilterDefinition[] = [];

  for (let index = 0; index < columns.length; index += 1) {
    const label = collapseWhitespace(columns[index]!.label);
    if (!label || ACTION_HEADER.test(label)) continue;
    if (excluded.has(label.toLowerCase())) continue;

    const values = new Set<string>();
    for (const raw of columns[index]!.values) {
      const value = collapseWhitespace(raw);
      if (!value || value === '—' || value === '-') continue;
      values.add(value);
    }
    if (values.size === 0 || values.size > 20) continue;
    const options = [...values].sort((a, b) => a.localeCompare(b));
    if (!isCategoricalFilter(label, options)) continue;

    const baseKey = slugifyColumn(label);
    if (excluded.has(baseKey)) continue;
    const key = uniqueFilterKey(baseKey, usedKeys);
    usedKeys.add(key);
    filters.push({
      key,
      label: config.rename?.[key] ?? label,
      options,
      columnIndex: index,
    });
  }

  return filters;
}
