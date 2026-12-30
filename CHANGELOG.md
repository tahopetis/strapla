# Changelog

All notable changes to Strapla are documented in this file.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).

**Versioning switch.** Release 0.5.0 is the first Semantic Versioning release. Earlier releases used
calendar versions — `2026.12.0` identified the release month — and from 0.5.0 the version is
MAJOR.MINOR.PATCH. The 0.x line is the public beta; 1.0.0 marks general availability. The legacy tag
`v2026.12.0` remains published and pullable, but it is superseded and will not receive further
releases. `2026.12.0` is the baseline for this file; no 0.1.0 was ever released, so no section is
kept for it. **0.6.0 was never released:** the 0.5.0 successor took the 0.7.0 number, and no 0.6.0
build or tag was ever published.

## [Unreleased]

### Changed

**Fluid full-width shell** (#172)

- The application shell no longer caps at 1280px (1536px on wide displays): the header, body and root
  loading skeleton fill the viewport minus the existing 16px gutter, while the sidebar keeps its
  208px width. Dense tables, dashboards, forms and reports use the extra room; the Help guide keeps
  its prose at a readable measure. The layout guard now asserts the shell fills 1366, 1440 and 1920
  viewports.

**Shared table filtering, pagination and sticky headers** (#174)

- Every data-list table now runs through one `DataTable` shell: a filter bar with quick search and
  auto-derived categorical dropdowns (with per-table overrides), 25-row pagination with a
  10/25/50/100 size selector and First/Prev/numbered/Next/Last controls, and a 70vh scroll box with a
  sticky header row. Filter/page/size state lives in namespaced URL parameters
  (`<tableKey>.q`, `<tableKey>.<filter>`, `<tableKey>.page`, `<tableKey>.size`), so tables on the
  same page stay independent and Back/Forward restores them. Transient form/wizard preview tables are
  unchanged.
- Reports keep their custom-field filter form and whole-report totals, now labelled **Whole report
  total — all rows** on every page; export stays whole-report, and print prints every row matching
  the active screen filters across pages with repeated headers and totals once at the end.
- The audit trail drops its separate filter card and 200-row cap: the shared filter bar drives
  server-side filtering (debounced search) and true server count + offset/limit pagination, while CSV
  export keeps the active filters and its 5000-row cap.

**Annual plan views are tabs** (#173)

- The annual plan page is split into three URL-driven tabs: **Overview** (plan summary, Corrections
  after close, Budget revisions, Carry-in receipts and a draft callout linking to Programs),
  **Programs (n)** (the annual programs register plus the activation strip) and **Recurring
  operations (n)** (the recurring ops register). `?tab=overview|programs|recurring-ops` is
  bookmarkable: refresh, back/forward and unknown values falling back to Overview all work, and tab
  links keep the other query parameters while swapping only `tab`.
- Program and recurring-ops create/edit/void actions and annual-plan activation return to the tab
  they were submitted from via a validated same-plan `returnTo` (keeping filters, page and flash
  message); the import wizard returns to the tab it was opened from. Program correction links and
  the program page carry-in link target their tabs.

### Security

**minimatch advisory cleared** (#172)

- `minimatch` is overridden to 11.0.25 in `pnpm-workspace.yaml`, clearing CVE-2026-162207
  (GHSA-p9q2-3w37-w9wr, medium — superlinear compile-time CPU DoS) from the lockfile; its transitive
  `@isaacs/nonrecursive-glob-match` and `brace-expansion` move with it.

## [0.10.0] - 2026-12-29

### Added

**Annual program Owner and shared Owner suggestions** (#165)

- Annual Programs now carry an optional **Owner** (the division/accountable-owner label), stored in
  the new nullable `annual_programs.owner` column (migration `0017`). It is metadata: editable on a
  draft or active plan alongside name and notes, correctable with a reason after close, included in
  the audit snapshots, and shown in the program register, program thread page, and the Annual plan by
  SI and program and Budget versus actual reports and their CSV/XLSX exports (blank shown as
  **Unassigned**).
- All four Owner inputs — Strategic Initiative, Annual Program, Project and Recurring Ops Item — now
  share a suggestion list of the distinct Owner values already used in the current strategic plan,
  while keeping free text allowed.
- Both the Plan-Data Import and Opening-Balance Import `annual-programs` templates gained an optional
  **Owner** column.

**Division budget and spend report** (#167)

- New **Reports → Division budget and spend** page (`/reports/division`) for the current strategic
  plan. It groups money by the live **Owner** value (trimmed, case-insensitive, blank as
  **Unassigned**) in two summary tables: **Budget owned** (annual programs by Program Owner plus
  recurring ops by item Owner) and **Projects run** (project year allocations, commitments and spend
  by Project Owner). It supports CSV/XLSX/print exports and the corrected-after-close marker, and has
  no custom-field columns or drill-down.

### Changed

**Recurring operations are a register table** (#166)

- The annual plan page's **Recurring operations** section replaces per-item cards and the always-open
  add card with a single table matching the Annual programs register: Item, Category, Owner, Opex
  budget, Carry-in, Available, and row actions. Add/Edit/Correct are dialogs; **Open commitments &
  spend** and **Void item** remain on the row, and notes/custom fields show under the row. The table
  stays budget-focused; execution figures remain on the item page and annual-plan report.

### Fixed

**Plan import: Continue to wiring no longer commits immediately** (#163)

- In the three-step plan-data import popup, the action row reused one `<button>` node across step 2
  and step 3 and React mutated its type from `button` to `submit` during the click. **Continue to
  wiring** therefore submitted the form as a commit before rows could be unticked or parents wired
  manually. The two buttons now keep distinct React keys, so continuing opens the wiring table and
  the commit happens only on **Import N row(s)**. The import E2E asserts that step 3 stays editable
  after continuing and that the intended parent is prefilled.

## [0.9.0] - 2026-12-26

### Added

**Recurring ops carry a code and are importable** (#157, #158)

- Every **Recurring Ops Item** now has a `code`, unique within its annual plan
  (`RO-<FY>-<NNN>`). The add form suggests the next code, the code is editable on the item form,
  shown on the annual plan card and item page, recorded in the audit trail, and included in the
  annual-plan report and its CSV/XLSX export. Migration `0016` backfills existing items
  deterministically and adds the unique index; voided items keep their code.
- The **Plan-data import** popup gained a parentless **Recurring ops** data set (annual plans), and
  the one-time **Opening-Balance Import** gained the same data set. Both share one declared field
  list — Code, Name, Category, Owner, Opex budget, Opex carry-in, Notes, plus the active
  custom-field columns — and generate CSV/XLSX templates. Category must match an active spend
  category exactly; duplicate codes (against existing live or voided items and within the file)
  are row errors; carries one audit entry per item with the existing load reason.

### Fixed

**Form grids align their inputs when labels wrap** (#155)

- The shared field components are now two-row subgrids inside multi-column form grids, so an input
  stays aligned with its row neighbours when a label wraps to a second line (`Prior program budget
  consumed (capex)` in the Add initiative dialog was the visible case). The same rule covers every
  form using the shared fields, including custom-field inputs. `e2e/layout.spec.ts` asserts the Add
  initiative row geometry at the supported desktop viewports.

**Large XLSX imports no longer hit the 1 MB Server Action limit** (#156)

- Next.js caps Server Action request bodies at 1 MB by default; a larger upload was rejected before
  the import action ran, surfaced as the global error screen, and left no server log. The limit is
  now 12 MB, covering the app's advertised 10 MB file cap with multipart overhead.
- Both import wizards pre-check the selected file size and show an inline refusal for a file over
  10 MB instead of submitting it.
- The foundation E2E uploads a valid XLSX larger than 1 MB through the production build and checks
  the over-10 MB inline refusal.

### Changed

**Dependencies refreshed** (#154, #159)

- `next` and `eslint-config-next` 16.5.0 → 16.5.3, `postgres` 4.2.0 → 4.3.0,
  `@playwright/test` 1.65.2 → 1.66.0, `@types/node` 26.6.11 → 26.6.12, `@types/react`
  19.3.3 → 19.3.4 and `postcss` 8.5.34 → 8.5.35. The full regression was run against this tree.
- `vite` (vitest's peer) is pinned to 8.4.4 and `semver` to 6.3.2 / 7.8.6 through
  `pnpm-workspace.yaml` overrides, clearing CVE-2026-140097 and CVE-2026-137201 from the lockfile.

### Security

**Container base packages are refreshed on every build** (#161)

- The published image reused a cached `apk upgrade` layer that still carried busybox 1.37.0-r32
  (CVE-2026-124747, CVE-2026-38754). The docker and image-scan workflows now rebuild the `base`
  stage without cache (`no-cache-filters: base`), so the post-publish image scan resolves the
  current Alpine packages and passes.

### Tests

**Regression selector cleanup** (#160)

- Two E2E heading assertions were updated to the recurring-ops code prefix; the full regression
  (`tier=all`) is green again.

## [0.8.1] - 2026-12-14

### Fixed

**Dialogs are centred again, and the desktop layout uses the width it has** (#144)

- Every add, edit and confirmation dialog opened in the top-left corner of the screen. Tailwind's
  preflight zeroes the margin that centres a native dialog; one rule restores it for all 22 of them.
- The shell is one container. Pages are still designed at 1280, but a wider display now gets a wider
  shell instead of a third of the screen in empty gutter, and the header can no longer drift away from
  the body's edges.
- **Plan versus execution** has its own full row, so seven Rupiah columns no longer clip a header
  mid-word inside a half-width card.
- Ten stat cards in four columns left two permanently empty slots. The eight budget figures keep the
  grid; **fiscal-year commitments** and **flags** form a status row beneath it. **In-app spend** and
  **fiscal-year commitments** gained the sub-line they were missing.
- Below 1024px the sidebar becomes a scrollable tab row, instead of leaving a 390px screen about 126px
  of page.

`e2e/layout.spec.ts` now asserts the geometry at 1366, 1440 and 1920 in `ci`; the rules are written
down in [`docs/UI-STANDARD.md`](docs/UI-STANDARD.md).

### Changed

**Dependencies moved to their current patch lines** (#142, #143, #147)

- `next` and `eslint-config-next` 16.4.6 → 16.5.0, `@playwright/test` 1.65.1 → 1.65.2 and `postgres`
  4.1.1 → 4.2.0. No workflow or API change; the framework minor was proved by the full regression
  before it merged.
- `exceljs` is loaded through a native `require` (`serverExternalPackages` in `next.config.mjs`).
  `unzipper` 0.12 reaches for the optional `@aws-sdk/client-s3` when a caller opens an S3-hosted zip —
  a path this app never takes, but one the bundler cannot resolve.

### Security

**Two transitive advisories removed** (#146)

- `unzipper` 0.10.14 (CVE-2026-59972, high — Zip Slip) and `glob` 7.2.3 (CVE-2026-144291, medium —
  ignore-pattern bypass) reached the tree through `exceljs` 4.4.0, which is already the newest
  release. Both are overridden to their patched lines in `pnpm-workspace.yaml`; `pnpm audit` reports
  no known vulnerabilities.

## [0.8.0] - 2026-12-03

### Added

**Plan data is imported through a three-step popup wizard** (#129)

- The plan-data import is a menu entry on the strategic plan, annual plan and projects pages, not a
  separate page. One popup per data set: download the template and upload it, validate it (every bad
  row by line, nothing written), then wire each row to its parent in a table and commit. Unticked
  rows are skipped, the commit re-validates every parent and writes in one transaction, and every
  created record gets its own audit entry.
- Strategic initiatives are importable for a draft strategic plan. Annual programs, projects and
  project-year allocations import for a draft annual plan; the templates carry only the list and an
  optional intended-parent hint, never a parent code.

**Instance settings for time zone and currency** (#131)

- Administration → Instance settings configures the time zone, number locale, ISO currency and the
  currency's minor unit. Money and dates everywhere (pages, reports, exports, forms) follow it; the
  change is audited. The defaults are the shipped values, and stored integers stay valid because the
  default currency has no minor units ([ADR-0009](docs/adr/0009-instance-settings.md)).

### Changed

**User-facing copy describes the product, not this deployment** (#130)

- Removed internal document citations, narrated fiscal history, and deployment-specific org/locale
  wording from the interface, the generated import templates, report exports, error messages, fixtures
  and the e2e sample data. Domain vocabulary (opening balance, carry-over receipt, ledger, close
  snapshot, ijin prinsip) stays and is defined where a new user meets it.
- The Help page is self-contained: it explains the workflows itself and no longer points at
  repository filenames.
- `pnpm copy:guard` now scans the `.ts` sources as well as the components and pages, flags section
  citations, deployment-history phrasing and narrated interpolated years, and runs with an empty
  allowlist.

**Plan registers are tables with add and edit dialogs** (#128)

- Plan registers use the shared `Table` / `Th` / `Td` primitives: the project
  register, the strategic initiatives, the **Annual plans** list, the annual programs, **Archived
  plans**, the revision lines, and the opening-balance tables (data sets, initiative envelopes,
  program carry-in, project opening position, control totals). A wide table scrolls inside the
  wrapper on a narrow window; there is no card fallback.
- Create and edit forms open in the shared `Modal` `<dialog>` from a button instead of rendering
  inline: **New project**, **New annual plan**, **New strategic plan**, **Add initiative** and
  **Add program** are primary buttons, while **Edit plan**, **Edit initiative**, **Edit program**,
  **Archive plan** and the void confirmations sit beside the record they act on. A closed add/edit
  dialog mounts no form, and a refused submission keeps the dialog open with the echoed values.
- The **Activate plan** / **Activate annual plan** form moves out of the page header to a
  full-width strip attached below the plan table, shown only while an activatable draft exists. The
  page header keeps the status badge and the other header actions.
- The `/plan` overview keeps its KPI cards, and plan detail pages stay record views; only the
  collection pages became tables.

### Documentation

- `docs/USER-GUIDE.md` §2.3, §3.1, §3.2, §3.3, §3.6, §3.9 and §6.6 describe the table-first plan
  registers, the add/edit dialogs and the activation strip below the table.

## [0.7.0] - 2026-11-30

### Added

**Budget revisions and the per-component envelope** (#112, #114, ADR-0006 §4–5)

- An active annual plan changes a program budget only through a numbered, immutable **budget
  revision** (`REV-<FY>-<nnn>`): header (date, reason, actor, optional decision reference) plus signed
  per-component lines that either change a program budget or de-allocate a project year allocation.
  A revision can be posted before the steering committee decides — the plan header then shows
  *awaiting decision reference* until the decision is recorded, which attaches the reference as
  metadata only. The **revision register** (`/plan/annual/{id}/revisions`) lists every revision, its
  lines and the program links; the program money line shows initial budget, posted revisions and the
  effective budget.
- **Effective budget** = initial budget + the sum of posted revision deltas, per component, and it is
  what availability, remaining, close candidates, reports and the dashboard read. Draft years keep the
  plain edit form; the freeze starts at activation.
- The **switch floor**: a de-allocation may not take an allocation below its open commitments plus
  current-year spend. A balanced switch is two linked lines, a zero-budget program can be funded by a
  revision, and an unbalanced switch or one above the donor's unallocated budget is refused. Capex and
  opex never shift between components.
- The five-year SI envelope and the prior program budget consumed are held **per component**
  (`envelope_capex` / `envelope_opex`, `prior_program_budget_used_capex` / `_opex`), and the BR-2
  envelope flag is computed per component. Migration `0010` splits the columns and defaults to zero:
  an upgrading deployment must capture the old approach figure from v0.5.0 and re-enter the split —
  the procedure is in `docs/operations.md`. Migrations `0011`–`0014` add the revision-line index, the
  carry-over ledger and close snapshot, their target index, and the not-carried reason check with the
  cache repair.

**Carry-over ledger and close snapshots** (#113, #115, ADR-0006 §2–3)

- Carry-in is derived from an append-only **carry-over ledger** (`carry_over_entries`): origin (`close`,
  `opening` or `manual`), source and target annual plan, entity type, source and target entity,
  component, amount, reason, actor and the one-hop carry-of-carry lineage. The sum of receipts for a
  target entity and component is its carry-in; nothing updates or deletes an entry and there are no
  reversal entries.
- `carry_in_capex` / `carry_in_opex` on annual programs and project year allocations are now a
  **guarded cache** the ledger service alone writes, and migration `0012` backfills ledger receipts
  from the old columns. A program or allocation never has a typed carry-in field.
- A year close writes a **close snapshot** per entity and component — available, carried and
  not-carried amounts plus the owner's reason — with database checks that `available = carried +
  not_carried` and that the carried amount equals the ledger sum. The close receipt shows the snapshot,
  the target links and the ledger receipts; the opening-balance and reasoned manual receipts are the
  other entry points.
- The planned and actual carry surfaces read the ledger: program money line, revision register, close
  receipt, carry-receipt form, and the carry-in columns in reports and the dashboard.

**Closed-year audited corrections** (#108)

- A closed fiscal year accepts reasoned, audited in-place corrections of existing plan records: annual
  programs, project year allocations, projects (including their ijin prinsip and opening figures),
  recurring ops items and commitment entries. Each save is recorded in the audit trail under the
  `correction` action rather than `update`, and the record, its history, the closed annual plan's
  **Corrections after close** card and the close receipt's corrections notice all show it.
- The **Correct record** affordance reveals the existing edit form under a banner on a closed page;
  before the click the form is not rendered. Draft and active years keep the plain edit form, and the
  save rules are unchanged.
- The four reports and their CSV/XLSX exports read the live corrected figures and mark a row resting
  on a corrected record with a **Corrected after close** badge and export column, plus a footnote
  saying the close snapshot remains the historical record. A marker never changes a total.
- A correction never writes the close snapshot, the carry-over ledger or the ledger-backed
  `carry_in_*` caches on programs and allocations; there is no reopen, rollback or version restore, no
  create, void or status change in a closed year, and no budget revision (revisions stay active-only).
  A program's or allocation's carry-in is not correctable: it is derived from the ledger, and a wrong
  receipt is fixed in the receiving year (ADR-0007). A recurring ops item is outside the ledger and
  outside the year close, so its single carry-in is an ordinary in-place field and is corrected with
  its budget.
- A correction adds no schema object of its own: whether a record was corrected after close is derived
  from `audit_entries.action = 'correction'` for that entity.

**Strategic plan succession** (#109)

- One strategic plan is active or draft at a time; a plan is archived only when every annual plan
  under it is closed (a draft plan, which has none, may be archived directly), and archived plans are
  final and read-only. A new plan is refused while one is active or draft.
- The annual plan in the strategic plan's end year closes as a **final close**: no next-year annual
  plan is required, every available amount is recorded as not carried with a reason and no carry-over
  entries are written, while the snapshot invariants (available = carried + not carried, carried =
  ledger sum) still hold. Every other year keeps the ordinary close and its next-year target.
- A successor plan can be created once no plan is active or draft; its start year must be after every
  archived plan's end year and defaults to the year after the most recent archived plan. It starts
  empty and as a draft. Nothing carries across the boundary — no budget, carry-in, initiative, program
  or project — and opening balances stay first-plan-only.
- Horizon edits are refused when the new range would exclude an existing annual plan or a project's
  full-life years, and the message names the record; a signed-off plan's start year cannot move, so
  early termination shrinks from the end. Ending a plan early is: shrink the horizon, final-close it,
  archive it.
- A read-only **Archived plans** list and per-plan read-only pages show each plan's name, horizon,
  archived date and reason from the status-change audit entry, its initiatives with envelope figures,
  and its annual plans, annual programs and projects, linking into the existing read-only annual plan,
  program, project and allocation pages. With a successor present every surface uses the non-archived plan; until then the
  archived plan stays visible with a prompt to create the successor.

**Administrator-managed spend categories** (#107)

- **Administration → Spend categories** manages the list behind the **Category** field of spend
  entries and recurring ops items: create a category, rename it (reason required, audited with the
  before and after name), reorder with **Move up** / **Move down** (persisted sort order, audited
  without a reason, matching custom fields), and deactivate or reactivate it (reason required). The
  reorder controls are disabled at the top and bottom of the list.
- There is no delete (BR-24): deactivation is the retirement path. A deactivated category disappears
  from the spend and recurring-ops pickers while every existing spend entry and recurring ops item
  keeps displaying the stored name, and its name stays reserved until the category is reactivated.
- Each row shows its usage count, listing only the record kinds in use (`3 spend entries`,
  `2 spend entries · 1 recurring ops item`) or `Not used yet`.
- Duplicate names are refused inline and case-insensitively: `A spend category named “X” already
  exists.` for an active name, and `An inactive spend category already uses the name “X”. Reactivate
  it instead.` when a retired category holds it.
- Editing a spend entry or recurring ops item whose category was deactivated keeps the stored
  category: the edit form offers the retired row as `<name> (inactive)` and the update accepts it
  unchanged. The startup seed inserts the default list only into an empty table, so a category the
  administrator renamed or retired is not resurrected on the next container start.
- The five mutations are audited as `spend_category_create`, `spend_category_update`,
  `spend_category_reorder`, `spend_category_deactivate` and `spend_category_reactivate` (entity
  `spend_category`), shown in the audit trail as *Spend category added / renamed / reordered /
  deactivated / reactivated* (entity *Spend category*).

**Recurring plan-data import** (#110)

- A draft annual plan now offers **Import plan data** (`/plan/annual/{id}/import`), separate from the
  one-time opening-balance wizard. It imports three data sets in dependency order — **annual
  programs**, **projects** and **project year allocations** — each with a generated CSV/XLSX template,
  an upload/validate step and one load per data set.
- Templates come from a declared field list per data set and append the entity's active custom fields
  as extra columns (the administrator's display name as the header); unknown columns are rejected, the
  XLSX workbook carries `Instructions` and `Data` sheets, and files are capped at 10 MB.
- Validation is all-or-nothing: every bad row is reported by physical line (spreadsheet row for XLSX)
  with the rule broken, and one invalid row writes nothing. Referential rules cover the SI code, the
  continuation program (same initiative, earlier year), the originating program, the project years
  (inside the plan horizon), the allocation's program (same initiative as the project's originating
  program) and duplicate allocations.
- The import is create-only: it never updates or deletes, an existing program code in the target year,
  an existing project code or an existing allocation for the project and year is refused with its line
  and the existing record named, and duplicate keys inside one file fail the file.
- The whole surface is refused while the target plan is not a draft, the previous fiscal year is
  closed, or carry-over entries already target the year. The annual-programs load is additionally
  refused once the year has live annual programs, and the project-year-allocations load once it has
  live allocations, so each data set loads once; the projects load needs the imported programs and
  refuses existing project codes per row.
- The cycle is: import programs → projects → allocations, close the previous fiscal year (its carry
  targets are the imported continuation programs), then activate the target year.
- One transaction per data set, one audit entry per created record with the load reason
  `Plan data — FY<year> import / <reference>`, custom-field values stored with the record, and a count
  reported after the load. Nothing touches the close snapshot, the carry-over ledger or the carry-in
  caches. Recurring ops items, commitments and spend are not importable; there is no copy-forward,
  and the import adds no schema change of its own.

### Changed

- **Breaking for an existing deployment:** the strategic initiative envelope and the prior program
  budget consumed are per component now, and migration `0010` **drops** the old single-figure columns.
  The new columns start at zero — the app does not invent a split — so an upgrading deployment
  captures the old figures from v0.5.0 and re-enters them per component (`docs/operations.md`).
- **Breaking for data readers:** carry-in is derived from the carry-over ledger instead of read from
  typed columns. The `carry_in_*` columns remain as a guarded cache that only the ledger service
  writes, and the year close writes one ledger entry per carried entity and component.
- A closed year is no longer wholly read-only: six existing record types accept reasoned, audited
  corrections while creates, voids, status changes and budget revisions stay blocked (ADR-0007).
- The administrator role now owns the spend-category list; the fixed default list is a first-run seed
  only, and every delivery is audited.

### Fixed

- **Administration → Spend categories** showed *Not used yet* for every category while records did
  reference it: the usage subqueries compared the category against the inner table's own `id`, so the
  counts were always zero. The counts are grouped per category and merged, and the regression pins the
  usage line.

### Documentation

- `docs/USER-GUIDE.md` §6.3 and §8.5 describe the correction workflow and what is still not
  correctable; `GLOSSARY.md`, `docs/data-model.md` and `docs/REGRESSION.md` are updated to match
  (ADR-0007, #108).
- `docs/adr/0008-plan-succession-and-final-close.md` records the decision; `docs/USER-GUIDE.md` §3.1,
  §3.2, §3.4, §3.6 and §6.5–6.6 describe the final close, the successor workflow, the archived plans
  list, first-plan-only opening balances and the project boundary; `GLOSSARY.md`, `docs/CHARTER.md`
  (BR-1, A1 and §6.7), `docs/data-model.md` and `docs/REGRESSION.md` (T4 `succession` tier) are
  updated (#109).
- `docs/USER-GUIDE.md` §8.4 (Spend categories) and §10.1–§10.3 describe the administrator-managed
  category list and its refusals, and §12 drops the old fixed-list limitation; the in-app Help,
  `GLOSSARY.md` and `docs/REGRESSION.md` are updated to match (#107).
- `docs/USER-GUIDE.md` §3.8 (Building a fiscal year with the import), §10.1 and §10.3 describe the
  three data sets, their templates and refusals; §6.1, §9, §11 and §12 place the import before the
  year close and drop the "only the opening balances can be imported" limitation.
  `docs/OPENING-BALANCE-LOAD.md` notes the shared import framework, `docs/CHARTER.md` (A13 and the
  out-of-scope list) drops "entered manually", and `docs/REGRESSION.md` adds the T2 plan-import coverage to the
  `revisions.spec.ts` row (#110).
- ADR-0006 records carry-in and budget revisions; `docs/data-model.md`, `GLOSSARY.md`, the user guide
  and the operations upgrade section describe the ledger, the close snapshot and the revision register
  (#112–#116).
- The README is rewritten for the release — product overview, architecture and funding-chain diagrams,
  quick start, testing model, security and a documentation index — and the superseded planning
  artifacts moved to `docs/archive/` behind a dated banner. `docs/README.md` indexes the set;
  `CONTRIBUTING.md`, bug and feature issue forms and a pull-request template were added.
- `docs/REGRESSION.md` is rewritten to match the suite: the four tiers, the accepted gaps with the
  reason each can wait, measured counts and runtimes, the weekly schedule, and the usage-count defect
  the baseline run found.

## [0.5.0] - 2026-11-22

First Semantic Versioning release and first public beta. The declared scope now covers the complete
plan → fund → execute → close → report loop: the 2026.12.0 release notes had listed execution, year
close and the dashboard as post-release scope, although that code had landed on `main` ahead of that
tag (PRs #33–#37).

### Added

**Execution and settlement** (#33, #34)

- Commitment entries attached to a project year allocation or a recurring ops item, with component,
  commitment date, reference and the open → partially settled → settled lifecycle; voiding requires a
  reason and is audited.
- Spend entries with category, vendor, date and reference, plus settlement links to one or more open
  commitments. Partial settlement is allowed, over-settlement beyond a commitment or beyond the spend
  amount is refused, and a spend amount cannot be reduced below what is already settled. Settlement
  links and the post-close treatment freeze once settlements exist, and the component is fixed once
  the spend is settled; a correction voids the spend and re-enters it (audited, never a hard delete).
- Cross-year settlement: a spend in a later year paying an earlier-year commitment is marked as
  cross-year, reported on its own line and excluded from the current year's remaining.
- Prior-year opening payments for commitments made before Strapla (`prior_year_opening`), excluded
  from current-year remaining and counted in cash actuals.
- Execution figures across all four reports and their CSV/XLSX exports: committed, open commitments,
  current-year spend, prior-year settlements, prior-year openings, lifetime commitments and spent to
  date; execution detail on the project allocation, recurring ops and project pages.
- Post-close settlement with a per-transaction treatment (#105): a payment recorded in an open year
  can settle a commitment whose annual plan is closed. The closed-year portion is either charged to
  the current year (the default: counts in current-year spend and reduces current-year remaining) or
  kept as a closed-year reserve (`post_close_treatment`). The reserve is reported as a prior-year
  settlement in the current-year report and as a separate "Post-close adjustments (reserve)" table in
  Budget vs actual, and never enters the locked close snapshot or the carry-over figures. The choice
  appears only when the target commitment's plan is closed, is recorded in the audit entry and
  freezes once the spend has settlements; voiding the spend removes both reporting effects. Migration
  `0009_gigantic_dark_phoenix` adds the nullable enum on `spend_entries`.

**Year close and multi-year** (#35, #36)

- Manual fiscal-year close requiring an active annual plan and an existing, not-closed next-year
  plan. Every carry-over amount is validated against the year's remaining or unallocated candidate,
  needs an approval reference and is stored in a locked close snapshot.
- Deliberate close confirmation (#63): a typed `CLOSE FY<year>` phrase, live carry-over totals and an
  explicit zero in each carry field; a blank carry field is refused instead of silently meaning zero.
- Closed-year locks: creating, editing and voiding plan records is blocked after the close;
  settlement lifecycle events (editing or voiding an existing spend) can still be recorded, and a
  payment in the open year can settle a closed-year commitment (see post-close settlement below).
- Carry-over into the next year's program and project allocation, a read-only closed state on the
  close page, and carry-in reconciliation.
- Program continuation threads linking an annual program to its next-year continuation, with the
  close-recorded carry-over and the target's carry-in shown side by side.
- Multi-year project allocations across fiscal years, including later-year allocations opened with
  carry-over.

**Portfolio insight** (#37)

- Portfolio dashboard with envelope, program budget plus carry-in, allocated, open commitments,
  in-app spend, remaining, fiscal-year commitments and flags; plan-versus-execution per component;
  fiscal-year status with its approval reference; program threads; recent audited activity and quick
  links.
- Audit search across actor, entity, action and reason with filters and CSV export.
- Reports hub and report catalogue descriptions updated for execution, prior-year settlement and
  prior-year opening lines.

**Opening-balance import** (#62, #67, #78)

- Import foundation: a declared field list for the three data sets (strategic initiatives, annual
  programs, projects), CSV and XLSX templates carrying type rules, an example row and the load reason
  convention, a typed parser with line-level errors, a dry run, and the `pnpm opening:template` and
  `pnpm opening:validate` commands. The parser never writes.
- Import wizard at Plan → Opening balances → Opening import: choose the data set, approval reference
  and file, validate, then load. A load is create-only, runs in one transaction, fails the whole file
  by line on duplicate records or unknown references, requires the first in-app annual plan to exist
  and be open, and writes one audit entry per created record with its reason; a project row with
  ijin prinsip data creates the ijin prinsip record too.
- Reconciliation landing page: a per-data-set checklist with template links, eight control totals
  comparing the spreadsheets with in-app totals, and a one-time, reasoned, audited sign-off that then
  becomes read-only. Migration `0005_opening_balance_reconciliation` adds the sign-off store.
- Administrator-defined custom fields are importable columns (#78): the live registry's active fields
  for the data set are appended to the app-owned columns, validated with the record form's rules,
  stored against the new record in the same transaction and included in the audit snapshot. A display
  name that repeats an app-owned header is suffixed `(custom field)`; custom-field number columns
  follow the signed-integer rule and never enter money rules.

**Custom fields** (#77, #91, #92, #93)

- A field registry per plan-record entity: name, stable machine key, text/number/date type, optional
  required flag and description, plus one JSON value row per record keyed by field id, so renaming a
  field never rewrites recorded values. Values are shown on forms, record panels, reports and exports
  and never enter money rules, remaining, flags, allocations or report totals.
- Entity coverage grew from four (strategic initiative, annual program, project, recurring ops item)
  to eight, adding ijin prinsip records, project year allocations, commitment entries and spend
  entries (#93). The registry arrived in `0006_chief_smasher`; `0008_foamy_ken_ellis` extended it to
  eight entities and added `report_preferences`.
- Administration: create, edit, archive (values kept, no hard delete), an administrator-ordered list
  with Move up/Move down (#93), usage count and stable key per field, and an optional example value
  used as the opening-import template example (#92; migration `0007_cold_ghost_rider`).
- Archived-field review and restore with a required reason, an audit entry and a name/key conflict
  guard against active fields on the same entity (#91).
- Reports show the entity's fields as extra columns, filter by one or more typed custom fields with
  AND composition (#93), and the export selects which custom columns to include. Per-user report
  column selections are remembered (#93; `report_preferences` in migration 0008).
- Readable audit labels for `custom_field_*` actions and the custom-field entity in the audit table
  and filter options (#92).

**UX and resilience** (#48, #85, #86)

- Shared form pattern for every server-action form: a refused submission keeps every entered value,
  marks the offending input `aria-invalid` and shows the message inline; the submit button disables
  and relabels while pending; success messages name the record created or changed; passwords are
  never echoed.
- Destructive actions (archive, void, deactivate, remove, cancel) open a native confirmation dialog
  that states the consequence and carries the audited reason.
- Activation of a draft strategic or annual plan moved from a closed disclosure into the page header,
  with the status badge beside it and the typed reason kept on refusal (#86).
- Fiscal-year badges on the dashboard, program thread page and annual-allocation cards link to the
  annual plan they name (#86).
- Loading skeletons for signed-in routes, a route error boundary with a support digest, styled 404
  pages inside and outside the app shell, and an explanation on the sign-in page when a browser still
  carries a cookie for a session the database no longer has (#48).

**Help**

- New in-app Help page (`/help`) with a condensed quick start, setup checklist, money rules, daily
  commitment/spend/settlement workflow, year close, reports/dashboard/audit and FAQ; linked from the
  main navigation and printable with the existing print/PDF button (#40).

### Changed

- **Year close** now requires the typed confirmation phrase and explicit carry amounts, replacing the
  one-click close and the silent blank-to-zero behaviour (#63).
- **Plan activation** lives in the plan page header instead of a closed disclosure (#86).
- **Opening import** takes its extra columns from the live custom-field registry instead of only the
  committed owner-column list, and validates imported values with the record form's rules (#78).
- **Custom fields** are ordered, their report filters compose, report columns are remembered per
  user, the entity list grew to eight (#93), archived fields can be restored (#91), and the
  administration row shows usage and the stable key (#92).
- **Forms** no longer redirect to `?error=...` on a recognized refusal: values and field errors are
  returned beside the form, while unexpected failures go to the styled error boundary (#85).
- **Repository and licence**: the repository is public under MIT (#80) and the GHCR package is public, so
  hosts no longer need a pull credential (#90); `latest` follows `main` while releases use SemVer image
  tags.

**Build, CI and dependencies**

- Copy guard (`pnpm copy:guard`) fails page and component copy that contains milestone IDs,
  hard-coded fiscal years or ADR/BR references outside a reasoned allowlist; CI runs it on pull
  requests and `main` (#64).
- The security gate logs one line per scanner as it finishes, so the SAST and IaC passes are visible
  in the job log (#79).
- Docker and CI: pull-request image builds cover both architectures (#80), the verify job has a
  30-minute timeout (#80) and the image build a 45-minute timeout (#61); the runtime image dropped
  npm and pnpm and pins the base image digest (#87).
- On-demand three-tier Playwright regression (#102): T1 foundation journey, T2 rule specs and T3
  read-only route sweep, with tier and grep inputs, serial execution, failure artifacts (HTML report,
  JUnit XML, traces/video) and a per-test job summary; `ci.yml` keeps the foundation and sweep on pull
  requests. `docs/REGRESSION.md` records the coverage map and known gaps.
- Node 26 LTS for CI and the container (with `engines >= 24`), TypeScript 6.0.3 and postgres 4.1.1
  (#61); Next.js 16.4.6 (#54); development dependency updates for Playwright, Tailwind, ESLint,
  PostCSS and Vitest (#53, #88).

### Fixed

- Stale milestone surfaces removed, fiscal years derived from the plan data instead of literals, and
  the UTC date bug fixed for commitment/spend defaults, execution-table dates and closed-at dates
  using the Asia/Jakarta clock; the help diagram and documentation references no longer hard-code the
  horizon (#47).
- Import template links built from the declared data-set list instead of the select's DOM value,
  closing a CodeQL `js/xss-through-dom` finding (#81).
- Editing a custom field no longer fails: the edit form carries the entity type its update schema
  requires, a gap left since the field registry was introduced (#91).
- Six triaged defects fixed together (#104): server-side closed-year guards for allocation updates and
  recurring-ops voids; settlement violations refuse inline instead of reaching the error boundary; the
  spend edit keeps the Component field while unsettled and shows the freeze after settlement; the
  project page and project register agree on lifetime commitments and BR-8; malformed record ids
  render the styled 404 instead of a database error.
- The header build badge normalises `STRAPLA_VERSION`: a tag build shows `v0.5.0` (never `vv0.5.0`)
  and a branch build shows `main` or `dev` as it is. Covered by unit tests.
- Security policy contradictions and the unwired image-scan waiver path corrected (#89).
- Documentation corrected from "private GHCR" to the public package, and the host-side pull
  credential removed from the deployment docs (#90).

### Security

- Fail-closed security gate (#50): gitleaks, osv-scanner and semgrep feed one SARIF decider with
  `PASS`, `FAIL`, `ERROR`, `SETUP` and `OFF` verdicts; a missing scanner, crash, bad configuration or
  expired waiver is red. Waivers need a reason and an expiry. Dependabot version updates added, with
  vulnerability alerts and automated security fixes enabled on the repository.
- Security contract persisted in `AGENTS.md` and `docs/agents/security.md`; Trivy misconfiguration
  scanner added and findings published as a 14-day artifact for triage (#51).
- Three Dependabot alerts cleared with scoped pnpm overrides for the affected uuid, minimatch and
  esbuild paths, rather than blanket upgrades (#58).
- Gate raised to `FAIL_ON=medium` with the backlog fixed instead of waived: every workflow action
  pinned to a full commit SHA, Dependabot cooldown added, zero findings across the four scanners
  (#59).
- Repository made public and MIT-licensed (#80): CodeQL (`javascript-typescript`), dependency review,
  secret scanning with push protection, private vulnerability reporting and branch protection; the
  image scan started report-only.
- CodeQL `js/xss-through-dom` finding fixed rather than waived (#81).
- Container image scan triaged and made blocking (#87): 30 findings (6 HIGH, 23 MEDIUM, 1 LOW) fixed
  by removing npm and pnpm from the runtime image, upgrading the flagged Alpine packages and pinning
  the base image digest. A CRITICAL/HIGH pass fails the build, a separate SARIF pass keeps every
  severity visible, and pull-request images are built and scanned locally.
- Dated image-scan waivers wired to the blocking pass only, so a waiver silences the gate but not the
  Security tab; one waiver store per check documented and ADR-0002 amended for the runtime-image
  change (#89).
- CodeQL merge protection at medium or higher (#95): a repository ruleset on `main` with no bypass
  actors requires the CodeQL tool and blocks alerts at medium and above plus analysis errors;
  dismissal with a reason is the waiver. ADR-0005 records the decision.

### Documentation

- `docs/USER-GUIDE.md` rewritten as the complete guide: first-run setup, concepts and vocabulary,
  hierarchy and statuses, portfolio setup, allocations, commitments/spend/settlement including
  cross-year and prior-year opening, reports and exports, year close and program threads, dashboard,
  administration, annual-cycle checklist, field reference, status transitions, common messages, FAQ
  and limitations; README and the in-app Help page point at it (#40).
- User journey review (`docs/USER-JOURNEY-REVIEW.md`) and the December CX enhancement proposal
  (`docs/UX-ENHANCEMENT-PROPOSAL.md`), re-cut for in-scope import and no development freeze, then
  finalised with configurable import attributes and the 41-day plan (no PR; commits 03b7ed8,
  9e2ca8b, 22fab06, f9bd831).
- GitHub issue-tracker configuration for agents, including the `gh-api` notes for this device
  (`docs/agents/`; no PR; commit 3856263).
- Feature documentation kept current across the user guide, data model, glossary, opening-balance
  workplan, UAT plan and regression guide (#62, #63, #67, #77, #78, #85, #86, #91, #92, #93, #95,
  #102); ADR-0005 added for CodeQL merge protection (#95) and ADR-0002 amended (#87, #89).
- Public GHCR corrected across README, operations, both affected ADRs, the go-live and UAT
  checkpoints and the release notes, so no deployment doc asks a host for a read:packages token
  (#90).

## [2026.12.0] - 2026-10-26

The first release, published under calendar versioning; superseded by [0.5.0]. It shipped the
planning and funding foundation and the deployment path:

- **Plan** (#24, #25, #26, #27, #28): skeleton and first-run setup; strategic plan and strategic
  initiatives with five-year envelopes; annual plans (draft → active → closed) and annual programs
  with capex/opex budgets and continuation links; projects with ijin prinsip, recurring ops items, and
  opening balances with a reconciliation view.
- **Funding** (#29, #30): project year allocations and program budget availability; the funding flag
  engine (BR-2, BR-7, BR-8, BR-9, BR-18 and related flags); four reports — SI five-year, annual plan,
  project register, budget versus actual — with CSV/XLSX exports and print views.
- **Administration** (#31, #32): local administrator accounts and database-backed sessions; member
  management with audit; append-only audit trail with filters and per-record change history; the
  December release readiness package.
- **Platform** (#24, #38, #39): Next.js 16, PostgreSQL 18 and Drizzle with forward-only migrations;
  multi-arch image, Compose deployment with nightly backups and `/healthz`; CI with unit tests and a
  Playwright end-to-end journey; the go-live deployment dry run and release image versioning.

The 2026.12.0 release notes scoped the release to planning, funding, administration and platform, and
declared execution, year close and insight as post-release work. That code had already landed on
`main` before the tag (PRs #33–#37) and is declared in scope for 0.5.0.

[Unreleased]: https://github.com/tahopetis/strapla/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/tahopetis/strapla/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/tahopetis/strapla/compare/v0.5.0...v0.7.0
[0.5.0]: https://github.com/tahopetis/strapla/compare/v2026.12.0...v0.5.0
[2026.12.0]: https://github.com/tahopetis/strapla/releases/tag/v2026.12.0
