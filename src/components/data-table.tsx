'use client';

/* eslint-disable react-hooks/set-state-in-effect -- the shell reads the server-rendered table DOM after mount and syncs URL state; the DOM is the external system being subscribed to. */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  DEFAULT_TABLE_PAGE_SIZE,
  TABLE_PAGE_SIZES,
  filterTableRows,
  pageWindow,
  paginateTableRows,
  readTableState,
  writeTableState,
  type TablePageSize,
  type TableState,
} from '@/lib/data-table';
import {
  scanTable,
  type DataTableFilterConfig,
  type InternalFilter,
  type ScannedGroup,
} from '@/lib/data-table-dom';

export type { DataTableExtraFilter, DataTableFilterConfig } from '@/lib/data-table-dom';

/**
 * The shared data-table shell (#174).
 *
 * It wraps the server-rendered table markup without duplicating row data:
 * filters, pagination and the sticky header sit around the same `<thead>`,
 * `<tbody>` and `<tfoot>` the page already renders. Client-side tables hide
 * non-matching / off-page rows with CSS classes (so printing can show every
 * matching row across pages); the audit trail uses `server` mode, where the
 * rows are already filtered and paged by the database and the controls update
 * the URL through the Next router.
 */

export interface DataTableServerSelect {
  /** Parameter suffix under `<tableKey>.` and the control's `name`. */
  name: string;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  allLabel?: string;
}

export interface DataTableServerProps {
  total: number;
  page: number;
  size: TablePageSize;
  q: string;
  selects: readonly DataTableServerSelect[];
  debounceMs?: number;
}

export interface DataTableProps {
  tableKey: string;
  children: ReactNode;
  tableClassName?: string;
  filterConfig?: DataTableFilterConfig;
  server?: DataTableServerProps;
}

interface DisplayState {
  total: number;
  filtered: number;
  page: number;
  totalPages: number;
  from: number;
  to: number;
  size: TablePageSize;
}

const DEFAULT_TABLE_CLASS = 'min-w-full divide-y divide-slate-200 text-sm';
const CONTROL_CLASS =
  'mt-1 block rounded border border-slate-300 bg-white px-2 py-1.5 text-sm shadow-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500';
const BUTTON_CLASS =
  'rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40';
const LABEL_CLASS = 'text-xs font-medium text-slate-600';

const EMPTY_STATE: TableState = {
  q: '',
  filters: {},
  page: 1,
  size: DEFAULT_TABLE_PAGE_SIZE,
};

const EMPTY_DISPLAY: DisplayState = {
  total: 0,
  filtered: 0,
  page: 1,
  totalPages: 1,
  from: 0,
  to: 0,
  size: DEFAULT_TABLE_PAGE_SIZE,
};

function currentUrl(pathname: string, search: string, hash = ''): string {
  return `${pathname}${search ? `?${search}` : ''}${hash}`;
}

export function DataTable({
  tableKey,
  children,
  tableClassName,
  filterConfig,
  server,
}: DataTableProps) {
  const router = useRouter();
  const tableRef = useRef<HTMLTableElement | null>(null);
  const serverSearchTimerRef = useRef<number | null>(null);
  const [groups, setGroups] = useState<ScannedGroup[]>([]);
  const [filters, setFilters] = useState<InternalFilter[]>([]);
  const [state, setState] = useState<TableState>(EMPTY_STATE);
  const [display, setDisplay] = useState<DisplayState>(EMPTY_DISPLAY);
  const [serverQuery, setServerQuery] = useState(server?.q ?? '');

  // Client tables: scan the rendered table whenever its markup changes and
  // initialise the view state from the namespaced URL parameters.
  useEffect(() => {
    if (server) return;
    const table = tableRef.current;
    if (!table) return;
    const scanned = scanTable(table, filterConfig);
    setGroups(scanned.groups);
    setFilters(scanned.filters);
    const keys = scanned.filters.map((filter) => filter.key);
    setState(readTableState(new URLSearchParams(window.location.search), tableKey, keys));
  }, [children, filterConfig, server, tableKey]);

  // Browser back/forward restores the table's own URL slice.
  useEffect(() => {
    if (server) return;
    const keys = filters.map((filter) => filter.key);
    const onPopState = () => {
      setState(readTableState(new URLSearchParams(window.location.search), tableKey, keys));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [filters, server, tableKey]);

  // Apply the current filters and page to the scanned rows.
  useEffect(() => {
    if (server || groups.length === 0) {
      if (!server) setDisplay(EMPTY_DISPLAY);
      return;
    }
    const filtered = filterTableRows(groups, state, filters);
    const pageInfo = paginateTableRows(filtered, state.page, state.size);
    const filteredSet = new Set(filtered);
    const pageSet = new Set(pageInfo.rows);
    for (const group of groups) {
      const filteredOut = !filteredSet.has(group);
      const pageOff = !filteredOut && !pageSet.has(group);
      for (const element of group.elements) {
        element.classList.toggle('data-table-row-filtered', filteredOut);
        element.classList.toggle('data-table-row-page-off', pageOff);
      }
    }
    setDisplay({
      total: groups.length,
      filtered: filtered.length,
      page: pageInfo.page,
      totalPages: pageInfo.totalPages,
      from: pageInfo.from,
      to: pageInfo.to,
      size: state.size,
    });
  }, [filters, groups, server, state]);

  // Server tables: sync the search box when the server answers a new query.
  useEffect(() => {
    if (!server) return;
    setServerQuery(server.q);
  }, [server]);

  function writeClientState(next: TableState, mode: 'push' | 'replace'): void {
    setState(next);
    if (typeof window === 'undefined') return;
    const keys = filters.map((filter) => filter.key);
    const params = writeTableState(new URLSearchParams(window.location.search), tableKey, next, keys);
    const search = params.toString();
    const url = currentUrl(window.location.pathname, search, window.location.hash);
    if (mode === 'push') window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }

  function updateClientState(patch: Partial<TableState>, mode: 'push' | 'replace'): void {
    writeClientState({ ...state, ...patch }, mode);
  }

  function clearClient(): void {
    writeClientState({ ...state, q: '', filters: {}, page: 1 }, 'push');
  }

  function serverUrl(nextQuery: string, nextSelects: Record<string, string>, page: number): string {
    if (!server) return window.location.pathname;
    const keys = server.selects.map((select) => select.name);
    const nextSize = server.size;
    const params = writeTableState(
      new URLSearchParams(window.location.search),
      tableKey,
      { q: nextQuery, filters: nextSelects, page, size: nextSize },
      keys,
    );
    const search = params.toString();
    return currentUrl(window.location.pathname, search, '');
  }

  function serverSelectValues(overrides: Record<string, string> = {}): Record<string, string> {
    const values: Record<string, string> = {};
    for (const select of server?.selects ?? []) {
      values[select.name] = overrides[select.name] ?? select.value;
    }
    return values;
  }

  function cancelPendingServerSearch(): void {
    if (serverSearchTimerRef.current === null) return;
    window.clearTimeout(serverSearchTimerRef.current);
    serverSearchTimerRef.current = null;
  }

  function updateServerFilters(overrides: Record<string, string>, mode: 'push' | 'replace'): void {
    cancelPendingServerSearch();
    const url = serverUrl(serverQuery, serverSelectValues(overrides), 1);
    if (mode === 'push') router.push(url, { scroll: false });
    else router.replace(url, { scroll: false });
  }

  function clearServer(): void {
    if (!server) return;
    cancelPendingServerSearch();
    const overrides: Record<string, string> = {};
    for (const select of server.selects) overrides[select.name] = '';
    setServerQuery('');
    const url = serverUrl('', overrides, 1);
    router.push(url, { scroll: false });
  }

  const serverDebounceMs = server?.debounceMs ?? 250;
  useEffect(() => {
    if (!server) return;
    if (serverQuery === server.q) return;
    const timer = window.setTimeout(() => {
      serverSearchTimerRef.current = null;
      const overrides: Record<string, string> = {};
      for (const select of server.selects) overrides[select.name] = select.value;
      const url = serverUrl(serverQuery, overrides, 1);
      router.replace(url, { scroll: false });
    }, serverDebounceMs);
    serverSearchTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (serverSearchTimerRef.current === timer) serverSearchTimerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- serverUrl reads current window.location
  }, [server, serverQuery, router, serverDebounceMs]);

  function setServerPage(page: number): void {
    if (!server) return;
    cancelPendingServerSearch();
    const url = serverUrl(serverQuery, serverSelectValues(), page);
    router.push(url, { scroll: false });
  }

  function setServerSize(size: TablePageSize): void {
    if (!server) return;
    cancelPendingServerSearch();
    const keys = server.selects.map((select) => select.name);
    const params = writeTableState(
      new URLSearchParams(window.location.search),
      tableKey,
      {
        q: serverQuery,
        filters: serverSelectValues(),
        page: 1,
        size,
      },
      keys,
    );
    const search = params.toString();
    router.push(currentUrl(window.location.pathname, search, ''), { scroll: false });
  }

  const serverHasActive = Boolean(
    server && (server.q.trim().length > 0 || server.selects.some((select) => select.value.length > 0)),
  );
  const clientHasActive =
    state.q.trim().length > 0 || Object.values(state.filters).some((value) => value.length > 0);
  const hasActive = server ? serverHasActive : clientHasActive;

  const showFilterBar = server ? server.total > 0 || serverHasActive : groups.length > 0 || clientHasActive;
  const total = server ? server.total : display.total;
  const filtered = server ? server.total : display.filtered;
  const page = server ? server.page : display.page;
  const size = server ? server.size : display.size;
  const totalPages = server ? Math.max(1, Math.ceil(server.total / server.size)) : display.totalPages;
  const from = server ? (server.total === 0 ? 0 : (server.page - 1) * server.size + 1) : display.from;
  const to = server ? Math.min(server.page * server.size, server.total) : display.to;
  const showPagination = filtered > size;
  const resultLabel =
    filtered === total
      ? `${total} ${total === 1 ? 'row' : 'rows'}`
      : `${filtered} of ${total} rows`;

  const windowPages = pageWindow(page, totalPages);

  function clearAll(): void {
    if (server) clearServer();
    else clearClient();
  }

  function renderPagination() {
    if (!showPagination) return null;
    return (
      <div
        className="screen-only mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600"
        role="group"
        aria-label="Pagination"
      >
        <p>
          Showing {from}–{to} of {filtered}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            Rows per page
            <select
              value={size}
              onChange={(event) => {
                const nextSize = Number(event.target.value) as TablePageSize;
                if (server) setServerSize(nextSize);
                else updateClientState({ size: nextSize, page: 1 }, 'push');
              }}
              className={CONTROL_CLASS}
            >
              {TABLE_PAGE_SIZES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              className={BUTTON_CLASS}
              disabled={page <= 1}
              onClick={() => (server ? setServerPage(1) : updateClientState({ page: 1 }, 'push'))}
            >
              First
            </button>
            <button
              type="button"
              className={BUTTON_CLASS}
              disabled={page <= 1}
              onClick={() =>
                server ? setServerPage(page - 1) : updateClientState({ page: page - 1 }, 'push')
              }
            >
              Prev
            </button>
            {windowPages.map((entry, index) =>
              entry === 'ellipsis' ? (
                <span key={`ellipsis-${index}`} className="px-1 text-slate-400" aria-hidden="true">
                  …
                </span>
              ) : (
                <button
                  key={entry}
                  type="button"
                  aria-current={entry === page ? 'page' : undefined}
                  className={
                    entry === page
                      ? 'rounded border border-slate-900 bg-slate-900 px-2 py-1 text-xs font-medium text-white'
                      : BUTTON_CLASS
                  }
                  onClick={() => (server ? setServerPage(entry) : updateClientState({ page: entry }, 'push'))}
                >
                  {entry}
                </button>
              ),
            )}
            <button
              type="button"
              className={BUTTON_CLASS}
              disabled={page >= totalPages}
              onClick={() =>
                server ? setServerPage(page + 1) : updateClientState({ page: page + 1 }, 'push')
              }
            >
              Next
            </button>
            <button
              type="button"
              className={BUTTON_CLASS}
              disabled={page >= totalPages}
              onClick={() =>
                server ? setServerPage(totalPages) : updateClientState({ page: totalPages }, 'push')
              }
            >
              Last
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {showFilterBar ? (
        <div
          className="screen-only mb-3 flex flex-wrap items-end gap-3"
          role="group"
          aria-label="Table filters"
        >
          <label className={LABEL_CLASS}>
            Search
            <input
              type="search"
              name={server ? 'q' : undefined}
              value={server ? serverQuery : state.q}
              placeholder="Search rows"
              onChange={(event) => {
                if (server) setServerQuery(event.target.value);
                else updateClientState({ q: event.target.value, page: 1 }, 'replace');
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') event.preventDefault();
              }}
              className={`${CONTROL_CLASS} w-56`}
            />
          </label>
          {server
            ? server.selects.map((select) => (
                <label key={select.name} className={LABEL_CLASS}>
                  {select.label}
                  <select
                    name={select.name}
                    value={select.value}
                    onChange={(event) => updateServerFilters({ [select.name]: event.target.value }, 'push')}
                    className={CONTROL_CLASS}
                  >
                    <option value="">{select.allLabel ?? 'All'}</option>
                    {select.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))
            : filters.map((filter) => (
                <label key={filter.key} className={LABEL_CLASS}>
                  {filter.label}
                  <select
                    value={state.filters[filter.key] ?? ''}
                    onChange={(event) =>
                      updateClientState(
                        {
                          filters: { ...state.filters, [filter.key]: event.target.value },
                          page: 1,
                        },
                        'push',
                      )
                    }
                    className={CONTROL_CLASS}
                  >
                    <option value="">All</option>
                    {filter.options.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
          <span className="pb-1.5 text-xs text-slate-500" aria-live="polite">
            {resultLabel}
          </span>
          {hasActive ? (
            <button type="button" onClick={clearAll} className={`${BUTTON_CLASS} mb-0.5 px-3 py-1.5`}>
              Clear
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="data-table-scroll">
        <table ref={tableRef} className={tableClassName ?? DEFAULT_TABLE_CLASS}>
          {children}
        </table>
      </div>

      {!server && groups.length > 0 && display.filtered === 0 ? (
        <div className="screen-only mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-600">
          <p>No rows match the current filters.</p>
          <button
            type="button"
            onClick={clearAll}
            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Clear filters
          </button>
        </div>
      ) : null}

      {renderPagination()}
    </div>
  );
}
