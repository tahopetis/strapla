import {
  collapseWhitespace,
  deriveAutoFilters,
  uniqueFilterKey,
  type TableFilterDefinition,
} from './data-table';

/**
 * DOM scanner for the shared data-table shell (#174).
 *
 * Kept apart from the React shell so the DOM-reading rules (logical row
 * grouping for detail rows and multi-tbody tables, auto-derived columns and
 * data-attribute filters) have a single, small home. The shell passes the
 * scanned groups to the pure filtering/pagination helpers in `data-table.ts`.
 */

export interface DataTableExtraFilter {
  /** Query suffix under `<tableKey>.`. */
  key: string;
  /** Visible dropdown label. */
  label: string;
  /** Attribute on each main row, e.g. `data-filter-si`. */
  attribute: string;
  /** Explicit options; without this the distinct attribute values are derived (≤ 20). */
  options?: readonly string[];
}

export interface DataTableFilterConfig {
  /** Set false to disable automatic column-derived dropdowns. */
  auto?: boolean;
  /** Column labels whose automatic dropdown is suppressed. */
  exclude?: readonly string[];
  /** Rename automatic dropdown labels, keyed by derived filter key. */
  rename?: Readonly<Record<string, string>>;
  /** Extra dropdowns sourced from a `data-*` attribute on each row. */
  extra?: readonly DataTableExtraFilter[];
}

export interface InternalFilter extends TableFilterDefinition {
  attribute?: string;
}

export interface ScannedGroup {
  elements: HTMLElement[];
  searchText: string;
  filterValues: Record<string, string>;
}

export interface ScanResult {
  groups: ScannedGroup[];
  filters: InternalFilter[];
}

function elementText(element: Element): string {
  const html = element as HTMLElement;
  return collapseWhitespace(html.innerText || element.textContent || '');
}

function cellDisplayText(cell: HTMLTableCellElement | undefined): string {
  if (!cell) return '';
  return elementText(cell);
}

export function scanTable(table: HTMLTableElement, filterConfig?: DataTableFilterConfig): ScanResult {
  const headRow = table.tHead?.rows[table.tHead.rows.length - 1];
  const headerCells = headRow ? Array.from(headRow.cells) : [];
  const headerLabels = headerCells.map((cell) => elementText(cell));

  interface RawGroup {
    elements: HTMLElement[];
    cells: HTMLTableCellElement[];
    mainRow: HTMLTableRowElement | null;
    searchParts: string[];
  }
  const rawGroups: RawGroup[] = [];
  const tbodies = Array.from(table.tBodies);

  if (tbodies.length > 1) {
    for (const tbody of tbodies) {
      const rows = Array.from(tbody.rows);
      if (rows.length === 0) continue;
      const first = rows[0]!;
      if (rows.length === 1 && first.cells.length === 1 && first.cells[0]!.colSpan > 1) {
        // A single colSpan placeholder row is not a data row.
        continue;
      }
      rawGroups.push({
        elements: [tbody],
        cells: Array.from(first.cells),
        mainRow: first,
        searchParts: rows.map((row) => elementText(row)),
      });
    }
  } else if (tbodies.length === 1) {
    let current: RawGroup | null = null;
    for (const row of Array.from(tbodies[0]!.rows)) {
      const cells = Array.from(row.cells);
      const isDetail = cells.length === 1 && cells[0]!.colSpan > 1;
      if (isDetail) {
        if (current) {
          current.elements.push(row);
          current.searchParts.push(elementText(row));
        }
        continue;
      }
      current = {
        elements: [row],
        cells,
        mainRow: row,
        searchParts: [elementText(row)],
      };
      rawGroups.push(current);
    }
  } else {
    // Fallback for a table without an explicit tbody.
    const rows = Array.from(table.rows).filter(
      (row) => row.parentElement?.tagName !== 'THEAD' && row.parentElement?.tagName !== 'TFOOT',
    );
    let current: RawGroup | null = null;
    for (const row of rows) {
      const cells = Array.from(row.cells);
      const isDetail = cells.length === 1 && cells[0]!.colSpan > 1;
      if (isDetail) {
        if (current) {
          current.elements.push(row);
          current.searchParts.push(elementText(row));
        }
        continue;
      }
      current = { elements: [row], cells, mainRow: row, searchParts: [elementText(row)] };
      rawGroups.push(current);
    }
  }

  const samples = headerLabels.map((label, index) => {
    const hasColumn =
      rawGroups.length > 0 && rawGroups.every((group) => index < group.cells.length);
    return {
      label,
      values: hasColumn ? rawGroups.map((group) => cellDisplayText(group.cells[index])) : [],
    };
  });

  const autoFilters =
    filterConfig?.auto === false
      ? []
      : deriveAutoFilters(samples, {
          exclude: filterConfig?.exclude,
          rename: filterConfig?.rename,
        });

  const extras = filterConfig?.extra ?? [];
  const filters: InternalFilter[] = autoFilters
    .filter(
      (filter) =>
        !extras.some(
          (extra) =>
            extra.key === filter.key ||
            extra.label.trim().toLowerCase() === filter.label.trim().toLowerCase(),
        ),
    )
    .map((filter) => ({ ...filter }));
  const usedKeys = new Set(filters.map((filter) => filter.key));
  for (const extra of extras) {
    const values = new Set<string>();
    if (!extra.options) {
      for (const group of rawGroups) {
        const raw = group.mainRow?.getAttribute(extra.attribute) ?? '';
        const value = collapseWhitespace(raw);
        if (value) values.add(value);
      }
      if (values.size === 0 || values.size > 20) continue;
    }
    const key = uniqueFilterKey(extra.key, usedKeys);
    usedKeys.add(key);
    filters.push({
      key,
      label: extra.label,
      options: extra.options
        ? [...extra.options]
        : [...values].sort((a, b) => a.localeCompare(b)),
      attribute: extra.attribute,
    });
  }

  const groups: ScannedGroup[] = rawGroups.map((group) => {
    const filterValues: Record<string, string> = {};
    for (const filter of filters) {
      if (filter.columnIndex !== undefined) {
        filterValues[filter.key] = cellDisplayText(group.cells[filter.columnIndex]);
      } else if (filter.attribute) {
        filterValues[filter.key] = collapseWhitespace(
          group.mainRow?.getAttribute(filter.attribute) ?? '',
        );
      }
    }
    return {
      elements: group.elements,
      searchText: collapseWhitespace(group.searchParts.join(' ')),
      filterValues,
    };
  });

  return { groups, filters };
}
