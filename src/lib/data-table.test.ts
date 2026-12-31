import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TABLE_PAGE_SIZE,
  filterTableRows,
  pageWindow,
  paginateTableRows,
  readTableState,
  slugifyColumn,
  deriveAutoFilters,
  writeTableState,
  type TableFilterDefinition,
  type TableRowLike,
  type TableState,
} from './data-table';

const FILTERS: TableFilterDefinition[] = [
  { key: 'status', label: 'Status', options: ['active', 'inactive'] },
  { key: 'owner', label: 'Owner', options: ['Ada', 'Grace'] },
];

describe('table state URL helpers (#174)', () => {
  it('reads namespaced search, filters, page and size with safe defaults', () => {
    const params = new URLSearchParams(
      'programs.q=workplace&programs.status=active&programs.page=3&programs.size=50&programs.other=x&other.q=keep',
    );
    expect(readTableState(params, 'programs', ['status', 'owner'])).toEqual({
      q: 'workplace',
      filters: { status: 'active' },
      page: 3,
      size: 50,
    });
  });

  it('falls back to defaults for missing, malformed or disallowed values', () => {
    expect(readTableState(new URLSearchParams(), 'programs', ['status'])).toEqual({
      q: '',
      filters: {},
      page: 1,
      size: DEFAULT_TABLE_PAGE_SIZE,
    });
    const params = new URLSearchParams('programs.page=-4&programs.size=999&programs.status=&programs.owner=Ada');
    expect(readTableState(params, 'programs', ['status', 'owner'])).toEqual({
      q: '',
      filters: { owner: 'Ada' },
      page: 1,
      size: DEFAULT_TABLE_PAGE_SIZE,
    });
    expect(readTableState(new URLSearchParams('programs.page=abc'), 'programs', [])).toMatchObject({
      page: 1,
      size: 25,
    });
  });

  it('writes only non-default values and keeps unrelated or sibling-table params', () => {
    const state: TableState = {
      q: 'work',
      filters: { status: 'active', owner: '' },
      page: 2,
      size: 50,
    };
    const params = writeTableState(
      new URLSearchParams('programs.owner=Ada&programs.q=old&programs.page=9&tab=programs&other.q=keep'),
      'programs',
      state,
      ['status', 'owner'],
    );
    expect(params.get('programs.q')).toBe('work');
    expect(params.get('programs.status')).toBe('active');
    expect(params.has('programs.owner')).toBe(false);
    expect(params.get('programs.page')).toBe('2');
    expect(params.get('programs.size')).toBe('50');
    expect(params.get('tab')).toBe('programs');
    expect(params.get('other.q')).toBe('keep');
  });

  it('removes defaults from the URL', () => {
    const params = writeTableState(
      new URLSearchParams('programs.q=work&programs.page=2&programs.size=50'),
      'programs',
      { q: '', filters: {}, page: 1, size: 25 },
      [],
    );
    expect(params.toString()).toBe('');
  });

  it('keeps repeated unrelated parameters intact', () => {
    const params = writeTableState(
      new URLSearchParams('cf=a&cf=b'),
      'programs',
      { q: '', filters: {}, page: 1, size: 25 },
      [],
    );
    expect(params.getAll('cf')).toEqual(['a', 'b']);
  });
});

describe('filterTableRows (#174)', () => {
  const rows: TableRowLike[] = [
    { searchText: 'PRG-1 Workplace Modernisation', filterValues: { status: 'active', owner: 'Ada' } },
    { searchText: 'PRG-2 Network Renewal', filterValues: { status: 'inactive', owner: 'Ada' } },
    { searchText: 'PRG-3 Security', filterValues: { status: 'active', owner: 'Grace' } },
  ];

  it('applies a case-insensitive substring search over the row text', () => {
    const state: TableState = { q: 'workPLACE', filters: {}, page: 1, size: 25 };
    expect(filterTableRows(rows, state, FILTERS)).toEqual([rows[0]]);
  });

  it('combines search and dropdowns with AND and matches dropdowns exactly', () => {
    const state: TableState = {
      q: 'prg',
      filters: { status: 'active', owner: 'Ada' },
      page: 1,
      size: 25,
    };
    expect(filterTableRows(rows, state, FILTERS)).toEqual([rows[0]]);
    const wrongCase: TableState = { q: '', filters: { status: 'ACTIVE' }, page: 1, size: 25 };
    expect(filterTableRows(rows, wrongCase, FILTERS)).toEqual([]);
  });

  it('filters a row out when it lacks the selected filter value', () => {
    const missing = [...rows, { searchText: 'No metadata' }];
    const state: TableState = { q: '', filters: { owner: 'Grace' }, page: 1, size: 25 };
    expect(filterTableRows(missing, state, FILTERS)).toEqual([rows[2]]);
  });
});

describe('paginateTableRows (#174)', () => {
  const rows = Array.from({ length: 137 }, (_, index) => ({ id: index + 1 }));

  it('slices the page and reports a 1-based inclusive range', () => {
    const first = paginateTableRows(rows, 1, 25);
    expect(first).toMatchObject({
      page: 1,
      totalPages: 6,
      from: 1,
      to: 25,
      total: 137,
    });
    expect(first.rows).toHaveLength(25);
    expect(first.rows[0]).toEqual({ id: 1 });

    const last = paginateTableRows(rows, 6, 25);
    expect(last).toMatchObject({ page: 6, from: 126, to: 137 });
    expect(last.rows).toHaveLength(12);
  });

  it('clamps an out-of-range page to the last page', () => {
    const clamped = paginateTableRows(rows, 99, 25);
    expect(clamped.page).toBe(6);
    expect(clamped.from).toBe(126);
    expect(clamped.to).toBe(137);
  });

  it('handles an empty result set without dividing by zero', () => {
    expect(paginateTableRows([], 3, 25)).toEqual({
      rows: [],
      page: 1,
      totalPages: 1,
      from: 0,
      to: 0,
      total: 0,
    });
  });
});

describe('pageWindow (#174)', () => {
  it('lists every page when there are few pages', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 6)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('collapses distant pages with ellipses but keeps first, last and neighbours', () => {
    expect(pageWindow(5, 10)).toEqual([1, 'ellipsis', 4, 5, 6, 'ellipsis', 10]);
    expect(pageWindow(1, 10)).toEqual([1, 2, 'ellipsis', 10]);
    expect(pageWindow(10, 10)).toEqual([1, 'ellipsis', 9, 10]);
  });
});

describe('deriveAutoFilters (#174)', () => {
  it('slugifies column labels into stable parameter keys', () => {
    expect(slugifyColumn('Fiscal year')).toBe('fiscal-year');
    expect(slugifyColumn('SI / program')).toBe('si-program');
    expect(slugifyColumn('  —  ')).toBe('filter');
  });

  it('derives dropdowns for low-cardinality short categorical columns', () => {
    const filters = deriveAutoFilters([
      { label: 'Status', values: ['active', 'inactive', 'active'] },
      { label: 'Component', values: ['capex', 'opex'] },
    ]);
    expect(filters).toEqual([
      {
        key: 'status',
        label: 'Status',
        options: ['active', 'inactive'],
        columnIndex: 0,
      },
      {
        key: 'component',
        label: 'Component',
        options: ['capex', 'opex'],
        columnIndex: 1,
      },
    ]);
  });

  it('excludes money, dates, long free text, actions and high-cardinality columns', () => {
    const many = Array.from({ length: 21 }, (_, index) => `Value ${index}`);
    const filters = deriveAutoFilters([
      { label: 'Amount', values: ['100', '200'] },
      { label: 'Capex budget', values: ['small', 'large'] },
      { label: 'When', values: ['01/02/2027', '03/04/2027'] },
      { label: 'Reason', values: ['A reason', 'Another reason'] },
      { label: 'Notes', values: ['x'.repeat(120), 'short'] },
      { label: 'Owner', values: ['Unassigned', 'Unassigned', 'Ada'] },
      { label: 'Actions', values: ['Edit', 'Void'] },
      { label: '', values: ['x'] },
      { label: 'Code', values: many },
    ]);
    expect(filters.map((filter) => filter.label)).toEqual(['Owner']);
    expect(filters[0]?.options).toEqual(['Ada', 'Unassigned']);
  });

  it('drops blank/em-dash values and excludes or renames via config', () => {
    const filters = deriveAutoFilters(
      [
        { label: 'Status', values: ['active', '—', ''] },
        { label: 'Owner', values: ['Ada', 'Grace'] },
        { label: 'Keep hidden', values: ['a', 'b'] },
        { label: 'Category', values: ['Hardware', 'Software'] },
      ],
      {
        exclude: ['Keep hidden'],
        rename: { owner: 'Responsible owner' },
      },
    );
    expect(filters).toEqual([
      { key: 'status', label: 'Status', options: ['active'], columnIndex: 0 },
      { key: 'owner', label: 'Responsible owner', options: ['Ada', 'Grace'], columnIndex: 1 },
      { key: 'category', label: 'Category', options: ['Hardware', 'Software'], columnIndex: 3 },
    ]);
  });

  it('keeps duplicate header labels addressable with unique keys', () => {
    const filters = deriveAutoFilters([
      { label: 'Year', values: ['2027', '2028'] },
      { label: 'Year', values: ['A', 'B'] },
    ]);
    expect(filters.map((filter) => filter.key)).toEqual(['year', 'year-2']);
  });
});
