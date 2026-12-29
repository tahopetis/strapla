# Strapla 0.10.0 — release notes

| Field | Value |
| --- | --- |
| Release | 0.10.0 — beta |
| Status | Beta (the `0.x` line; 1.0.0 marks general availability) |
| Release date | 2026-12-29 |
| Previous release | [0.9.0](https://github.com/tahopetis/strapla/releases/tag/v0.9.0) (2026-12-26) |
| Deployment | Docker Compose: app + PostgreSQL 18 + nightly backup; public GHCR |
| Release image | `ghcr.io/tahopetis/strapla:0.10.0` and `:0.10` on the `v0.10.0` tag push, multi-arch `linux/amd64` + `linux/arm64`; `:latest` follows `main`; `:sha-<shortsha>` is immutable per commit |
| Docs | [Changelog](https://github.com/tahopetis/strapla/blob/main/CHANGELOG.md) · [User guide](https://github.com/tahopetis/strapla/blob/main/docs/USER-GUIDE.md) · [Operations](https://github.com/tahopetis/strapla/blob/main/docs/operations.md) · [UI standard](https://github.com/tahopetis/strapla/blob/main/docs/UI-STANDARD.md) · [Regression](https://github.com/tahopetis/strapla/blob/main/docs/REGRESSION.md) · [Versioning](https://github.com/tahopetis/strapla/blob/main/docs/VERSIONING.md) |

## Why this release

Per [VERSIONING.md](VERSIONING.md) this is a **minor** release: Annual Programs gain an Owner (the
division label used for reporting), Recurring Operations become a register table matching Annual
Programs, and Reports gains a Division budget and spend view. The only schema change is the additive,
nullable migration `0017`. It also fixes the plan-data import's step-3 **Continue to wiring** button
committing before the wiring table could be edited (#163).

## Highlights

**Annual Program Owner and shared Owner suggestions** (#165)
- Annual Programs now carry an optional **Owner** (free text, up to 160 characters), stored in the new
  nullable `annual_programs.owner` column (migration `0017`). It is metadata, not money: editable on
  a draft or active plan alongside name and notes (budgets stay frozen), correctable with a reason
  after close, and included in the create/update/correct audit snapshots.
- Owner is shown in the annual plan program register, the program thread page, and the **Annual plan
  by SI and program** and **Budget versus actual** reports and their CSV/XLSX exports; a blank Owner
  shows as **Unassigned**.
- All four Owner inputs — Strategic Initiative, Annual Program, Project and Recurring Ops Item — now
  share a suggestion list built from the Owner values already used in the current strategic plan
  across live records; free text stays allowed.
- Both the Plan-Data Import and Opening-Balance Import `annual-programs` templates gained an optional
  **Owner** column.

**Division budget and spend report** (#167)
- New **Reports → Division budget and spend** page (`/reports/division`) for the current strategic
  plan, all fiscal years, with two summary tables:
  - **Budget owned** — annual programs grouped by Program Owner (capex/opex effective budget,
    carry-in, available, allocated to projects, unallocated, committed, spent and program remaining)
    plus recurring ops grouped by item Owner (opex budget, carry-in, committed, spent, remaining).
  - **Projects run** — project year allocations, commitments and spend by Project Owner and fiscal
    year, per component; no remaining column because the budget belongs to the program owner.
- Owners are trimmed and grouped case-insensitively (blank as **Unassigned**, ordered last); the
  current live Owner is used, with no historical owner snapshots. Voided records and cancelled
  projects (with their allocations) are excluded. Cross-year settlements and prior-year openings are
  not folded into remaining and have no separate columns here.
- Supports CSV/XLSX/print exports and the corrected-after-close marker; no custom-field columns or
  drill-down.

**Recurring operations are a register table** (#166)
- The annual plan page's **Recurring operations** section replaces per-item cards and the always-open
  add form with one register table matching Annual Programs: Item (code · name with notes),
  Category, Owner, Opex budget, Carry-in, Available and row actions.
- **Add recurring ops item**, **Edit item** and closed-year **Correct record** are dialogs;
  **Open commitments & spend** and **Void item** stay on the row, and custom-field values render in a
  sub-row. The table stays budget-focused; execution figures remain on the item page and report.

**Plan import: Continue to wiring no longer commits immediately** (#163)
- The plan-data import wizard's step-2 action row reused one button DOM node across steps 2 and 3;
  React mutated its type to `submit` during the click, so **Continue to wiring** committed the file
  before rows could be unticked or parents wired. The buttons now keep distinct React keys, and the
  import E2E asserts that step 3 stays editable after continuing.

## Upgrade notes

- **Migration `0017_annual_program_owner` is additive.** It adds the nullable `annual_programs.owner`
  text column and runs automatically on container start; there is no backfill and no manual SQL step.
  Existing programs stay blank and appear as **Unassigned** in reports until edited. **Back up
  PostgreSQL before upgrading** ([operations.md](operations.md)).
- **Annual-program import templates gained an optional Owner column.** Existing templates without the
  column still validate and load; download the new template if you want to load owners in bulk.
  Recurring Ops templates are unchanged.
- Deployments pinning `STRAPLA_TAG=0.9.0` (or a `sha-` tag) must change it to `0.10.0` (or a new
  `sha-` tag). `:latest` continues to follow `main`, not this tag.
- No API or authentication change.

## Verification

- The release PR passed `verify` (typecheck, lint, copy:guard, Vitest, production build, and the
  foundation + t3 + layout Playwright projects), `build`, `security-gate` (`SECURITY: PASS`), CodeQL,
  dependency review and the image scan.
- The full on-demand regression (`regression.yml`, tier `all`: foundation, t2, t3, succession) was
  dispatched against `main` (`0c5e6f1`) after the feature merge and passed:
  [run 52466870589](https://github.com/tahopetis/strapla/actions/runs/52466870589).
- The tag push builds and publishes the multi-arch image; the `0.10.0`, `0.10` and `sha-<shortsha>`
  tags are the release evidence, and the published `sha-<shortsha>` image passed the post-publish
  image scan.

## Known limitations

- The **Division budget and spend** report is summary-only: no custom-field columns or filters and no
  drill-down; the per-record reports remain the detail views.
- Owner is free text, so the report groups trimmed values case-insensitively and without a managed
  division list; review Owner spelling on records if a division appears split.
- The Budget owned table is intentionally wide (two component blocks for programs plus recurring ops);
  the layout guard checks it does not overflow the page, and the table wrapper scrolls horizontally on
  narrow desktop widths.
- Currency and minor-unit changes still reinterpret stored integers rather than convert them
  ([ADR-0009](adr/0009-instance-settings.md)); unchanged from 0.9.0.
