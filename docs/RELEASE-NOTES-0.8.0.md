# Strapla 0.8.0 — release notes

| Field | Value |
| --- | --- |
| Release | 0.8.0 — beta |
| Status | Beta (the `0.x` line; 1.0.0 marks general availability) |
| Release date | 2026-12-03 |
| Previous release | [0.7.0](https://github.com/tahopetis/strapla/releases/tag/v0.7.0) (2026-11-30) |
| Deployment | Docker Compose: app + PostgreSQL 18 + nightly backup; public GHCR |
| Release image | `ghcr.io/tahopetis/strapla:0.8.0` and `:0.8` on the `v0.8.0` tag push, multi-arch `linux/amd64` + `linux/arm64`; `:latest` follows `main`; `:sha-<shortsha>` is immutable per commit |
| Docs | [Changelog](https://github.com/tahopetis/strapla/blob/main/CHANGELOG.md) · [User guide](https://github.com/tahopetis/strapla/blob/main/docs/USER-GUIDE.md) · [Operations](https://github.com/tahopetis/strapla/blob/main/docs/operations.md) · [Regression](https://github.com/tahopetis/strapla/blob/main/docs/REGRESSION.md) · [Versioning](https://github.com/tahopetis/strapla/blob/main/docs/VERSIONING.md) |

## Why this release

Four deliveries landed after v0.7.0. The **plan-data import** is now a three-step popup wizard that
wires every row to its parent inside the app (#129); the **copy** describes the product rather than
this deployment, and the copy guard enforces it (#130); **time zone, locale and currency** moved from
compiled-in constants into instance settings (#131). The **table-first plan registers** (#128) —
collection pages as tables with add/edit dialogs and an activation strip — were merged after the
0.7.0 tag and ship here too.

Per [VERSIONING.md](VERSIONING.md) this is a minor release: it changes the import workflow and adds a
settings screen. All migrations are additive; no data conversion runs.

## Highlights

**Plan-data import is a three-step popup wizard** (#129)
- A menu entry on the strategic plan, annual plan and projects pages opens the wizard: download the
  template and upload it, validate it (every bad row reported by line, nothing written), then wire
  each row to its parent in a table and commit.
- Templates carry the list only. Annual programs, projects and project-year allocations are wired to
  a strategic initiative or a target-year program in the wizard; allocations derive their program
  from the project's wiring. Unticked valid rows are skipped; the commit re-validates every parent and
  writes the ticked rows in one transaction, one audit entry per created record.
- Strategic initiatives are importable for a draft strategic plan. The old
  `/plan/annual/<id>/import` page is retired in favour of the popup.

**Instance time zone and currency** (#131, ADR-0009)
- **Administration → Instance settings** configures the IANA time zone, number locale, ISO 4217
  currency and its minor unit. Every page, form, report, export and template follows it; each change
  is audited.
- Defaults are the shipped values (Asia/Jakarta, id-ID, IDR, 0 minor units), so existing data renders
  exactly as before and every stored integer stays valid. Money remains a safe integer, now
  interpreted as the configured currency's minor unit.
- The XLSX export names the configured currency; money inputs show its symbol and a currency-neutral
  unit hint.

**Generic copy, enforced** (#130)
- Internal document citations, narrated fiscal history and deployment-specific org/locale wording are
  gone from the interface, generated templates, exports, error messages, fixtures and e2e sample
  data. Domain vocabulary (opening balance, carry-over receipt, ledger, close snapshot, ijin prinsip)
  is kept and defined where a new user meets it.
- The Help page is self-contained: it explains the workflows itself and no longer points at
  repository filenames.
- `pnpm copy:guard` now scans the `.ts` sources as well as pages and components, flags section
  citations, deployment-history phrasing and narrated interpolated years, and runs with an empty
  allowlist.

**Table-first plan registers** (#128)
- The project register, strategic initiatives, annual plans, annual programs, archived plans,
  revision lines and opening-balance tables are tables with shared primitives; create/edit forms open
  in dialogs, and the activation form sits in a strip below the plan table.

## Upgrade notes

- **Migrations are additive.** `0015` creates the optional singleton `instance_settings` table and
  nothing else; no data is rewritten. A fresh or upgraded instance with no row behaves exactly as
  before.
- **Re-download the import templates.** Column sets changed: parent-code columns were replaced by an
  optional intended-parent hint, and the amount headers no longer carry a currency suffix. Files
  produced from older templates name columns the parser no longer knows and are refused by line —
  download the current template from the wizard before the next import. This applies to the plan-data
  templates and the opening-balance templates.
- **The annual-plan import is a popup.** `/plan/annual/<id>/import` returns 404; use **Import plan
  data** in the page header while the year is a draft.
- **Currency is an instance decision.** Stored amounts are interpreted in the configured minor unit;
  changing the currency or its decimal places reinterprets every stored integer and does not convert
  them. Choose the currency before entering data, or start a new instance. Existing deployments that
  keep the defaults need no action.
- No API, authentication or deployment change. `STRAPLA_TAG=0.8.0` (or a `sha-` tag) pins the image.

## Verification

- The release PR passed `verify` (typecheck, lint, copy:guard, Vitest, production build and the
  foundation + t3 Playwright projects), `build`, `security-gate` (`SECURITY: PASS`), CodeQL,
  dependency review and the image scan.
- The full on-demand regression (`regression.yml`, tier `all`: foundation, t2, t3, succession) was
  dispatched against the release commit before tagging.
- The tag push builds and publishes the multi-arch image; the `0.8.0`, `0.8` and `sha-<shortsha>` tags
  are the release evidence.

## Known limitations

- Build and Playwright run in CI only on the development host; the release commit is verified by the
  full regression before the tag.
- Currency/minor-unit changes do not convert existing figures (documented above and in ADR-0009).
- The number locale is part of the currency formatting setting: a self-hoster may want `en-US` even
  while keeping another currency.
