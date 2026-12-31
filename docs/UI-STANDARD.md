# UI standard

The rules a new screen has to follow, and the ones that were agreed after the 0.8.0 desktop review
(#144) rather than discovered. Read this before adding a page, a dialog or a table. It is deliberately
short: everything here is a decision someone has already had to make twice.

## Width

The shell is fluid. `src/app/globals.css` sets it on `.app-shell` to fill the viewport, with no
`max-width` cap; the header, the body and the root loading skeleton all use that one class, and each
layout adds the 16px (`px-4`) horizontal gutter. A page never sets its own `max-width` for layout; if
a prose page reads too wide, constrain the prose (the Help page wraps its content in a readable
measure), not the shell.

**1280px is the supported floor.** Design at 1280 and let a wider display show more of the same
layout. The app does not have a second, roomier composition.

## Navigation

The sidebar is 208px wide from `lg` up. Below `lg` the same links become a scrollable tab row above the
content, because a 208px column on a 390px screen leaves 126px for the page. No icon set is involved.

## Dialogs

Both primitives are native `<dialog>` elements opened with `showModal()`. The centring comes from one
rule in `src/app/globals.css`:

```css
dialog:modal { margin: auto; }
```

That rule exists because Tailwind's preflight sets `margin: 0` on `*`, which overrides the UA rule that
centres a dialog — without it every modal opens in the top-left corner. Do not remove it, and do not
add per-dialog centring classes: one rule covers all of them.

A new dialog uses `Modal` or `ConfirmDialog`. There is no hand-rolled dialog markup, no portal and no
side drawer. Width comes from `Modal`'s `className` on the existing `max-w` scale.

## Forms

Multi-column forms use the shared field components (`TextField`, `MoneyField`, `TextAreaField`,
`SelectField`, `CheckboxField`, and the custom-field inputs) and the shared grid pattern: a field is
a two-row subgrid so the inputs in a visual row stay aligned even when one label wraps to a second
line. Use a field's `className` for a column span; do not wrap a field in an extra `div` or hand-roll
label markup inside a form grid. `e2e/layout.spec.ts` checks the Add initiative dialog row alignment.

## Tables

Every data-list table uses `DataTable` from `src/components/data-table.tsx`; the shared-component
tables use the `Th`/`Td` cell primitives from `src/components/ui.tsx`, and migrated hand-rolled
tables keep their existing cell markup. `DataTable` supplies one shell: the filter bar above, the
sticky-header scroll box around the table, and the pagination bar below. The only plain `<table>`
elements left are the transient preview tables inside forms and the import wizard.

- `th` may wrap. A header cut mid-word is a defect, not a density decision.
- Money cells stay `whitespace-nowrap`; a number is never broken across lines.
- The scroll box is `max-height: 70vh` with `overflow: auto`; the header row is sticky at its top with
  an opaque background. Its horizontal scroll remains the safety net for a genuinely narrow window.
  Tables shorter than the box do not scroll.
- **Filters**: the bar has a quick search over visible row text and auto-derived single-select
  dropdowns from short categorical columns with at most 20 distinct values (money, date, long
  free-text and action columns are excluded; per-table overrides remove/add/rename filters). Filters
  and search combine with AND, apply immediately, reset to page 1 and have a Clear action; an empty
  result shows a Clear action. State is in the URL, namespaced per table:
  `<tableKey>.q`, `<tableKey>.<filter>`, `<tableKey>.page`, `<tableKey>.size`.
- **Pagination**: 25 rows by default, with a 10/25/50/100 selector, First / Prev / numbered pages /
  Next / Last and a "Showing X–Y of Z" summary; hidden when the table fits on one page. Filtering and
  paging are client-side over the server-rendered rows except the audit trail, which pages in the
  database (true count, offset/limit, immediate server-side filters, with the search box debounced)
  and removes its old 200-row cap.
- **Cards and width**: a seven-column money table does not go in a half-width card. If it needs the
  width, give it a row.
- **Reports**: `CustomFieldFilterForm` stays above the report and both filter layers combine;
  changing a custom-field filter preserves the table's own URL state. Whole
  report totals stay in the aligned `tfoot`, labelled **Whole report total — all rows** on every
  page; the existing note explains that totals and exports always cover the whole report. Export
  ignores screen filters and pagination. Print prints every row matching the active screen filters
  across all pages, repeats the `<thead>` on every page, prints `tfoot` once at the end, and omits
  the screen-only filter and pagination bars.

## Cards and stat grids

Keep every row full. Ten stat cards in a four-column grid leave two permanently empty slots; split the
list into whole rows at the render instead. A grid whose last row is ragged reads as unfinished at
every width, not only at the width it was noticed.

Every `Stat` gets a `hint`, including when the number is a zero: a bare `Rp 0` says nothing about
whether the figure is missing, unused or genuinely zero.

## Proving it

`e2e/layout.spec.ts` is the geometry guard: dialog centring on both axes, no horizontal page overflow,
the shell filling the viewport and the Help prose staying at a readable measure at 1366, 1440 and
1920, and the execution table fitting its card at 1440 and above. It runs in `ci.yml`
in a `layout` project that depends on `foundation` — deliberately, because on an empty database every
money cell is `Rp 0` and a layout guard would pass over the very bug it exists to catch.

A change that touches the shell, the navigation or the dashboard keeps that spec green. A change that
adds a dialog or a table adds a case to it if the existing three would not have caught the failure.
