# Strapla 0.9.0 — release notes

| Field | Value |
| --- | --- |
| Release | 0.9.0 — beta |
| Status | Beta (the `0.x` line; 1.0.0 marks general availability) |
| Release date | 2026-12-26 |
| Previous release | [0.8.1](https://github.com/tahopetis/strapla/releases/tag/v0.8.1) (2026-12-14) |
| Deployment | Docker Compose: app + PostgreSQL 18 + nightly backup; public GHCR |
| Release image | `ghcr.io/tahopetis/strapla:0.9.0` and `:0.9` on the `v0.9.0` tag push, multi-arch `linux/amd64` + `linux/arm64`; `:latest` follows `main`; `:sha-<shortsha>` is immutable per commit |
| Docs | [Changelog](https://github.com/tahopetis/strapla/blob/main/CHANGELOG.md) · [User guide](https://github.com/tahopetis/strapla/blob/main/docs/USER-GUIDE.md) · [Operations](https://github.com/tahopetis/strapla/blob/main/docs/operations.md) · [UI standard](https://github.com/tahopetis/strapla/blob/main/docs/UI-STANDARD.md) · [Regression](https://github.com/tahopetis/strapla/blob/main/docs/REGRESSION.md) · [Versioning](https://github.com/tahopetis/strapla/blob/main/docs/VERSIONING.md) |

## Why this release

This is the first release after the feedback from the real-machine deployment. Per
[VERSIONING.md](VERSIONING.md) it is a **minor** release: recurring ops gain a code field and a new
import data set, both with the additive migration `0016`. It also fixes two deployment-facing
defects (form-row alignment when labels wrap, and large XLSX imports over the 1 MB Server Action
limit) and refreshes the dependency and container-image security baseline.

## Highlights

**Recurring ops carry a code and are importable** (#157, #158)
- Every **Recurring Ops Item** now has a `code`, unique within its annual plan (`RO-<FY>-<NNN>`).
  The add form suggests the next code; the item form and card, the item page, the audit trail and
  the annual-plan report and CSV/XLSX export all show it. Migration `0016` backfills existing rows
  deterministically and adds the unique index; voided items keep their code.
- The **Plan-data import** popup gained a parentless **Recurring ops** data set, and the one-time
  **Opening-Balance Import** gained the same data set. Both share one declared field list — Code,
  Name, Category, Owner, Opex budget, Opex carry-in, Notes, plus active custom-field columns — and
  generate CSV/XLSX templates. Category must match an active spend category exactly; duplicate
  codes (against live or voided rows and within the file) are row errors; one audit entry per item
  carries the existing load reason.

**Form grids align their inputs when labels wrap** (#155)
- Shared form fields are two-row subgrids in multi-column form grids, so a label wrapping to a second
  line (such as `Prior program budget consumed (capex)` in the Add initiative dialog) no longer
  pushes its input below its neighbours. The rule covers every form using the shared fields,
  including custom-field inputs, and `e2e/layout.spec.ts` guards the Add initiative geometry.

**Large XLSX imports work, oversized files are refused inline** (#156)
- Next.js capped Server Action request bodies at 1 MB by default; a larger XLSX upload was rejected
  before the import action ran, surfaced as the global error screen and left no server log. The
  limit is now 12 MB, covering the app's advertised 10 MB file cap with multipart overhead.
- Both import wizards pre-check the selected file and show an inline refusal over 10 MB instead of
  submitting it. The foundation E2E uploads a valid >1 MB XLSX through the production build and
  checks the oversize refusal.

**Dependencies and container image baseline** (#154, #159, #161)
- `next` and `eslint-config-next` 16.5.0 → 16.5.3, `postgres` 4.2.0 → 4.3.0, `@playwright/test`
  1.65.2 → 1.66.0, `@types/node`, `@types/react` and `postcss` updated to their current patch lines;
  `vite` is pinned to 8.4.4 and `semver` to 6.3.2 / 7.8.6, clearing CVE-2026-140097 and
  CVE-2026-137201.
- The docker and image-scan workflows now rebuild the Dockerfile `base` stage without cache, so
  `apk upgrade` resolves Alpine's current busybox on every build instead of reusing a cached layer
  carrying CVE-2026-124747 / CVE-2026-38754.

## Upgrade notes

- **Migration `0016` is additive but does rewrite existing recurring ops rows** by adding their
  `code`. It runs automatically on container start, backfilling each annual plan's existing items
  as `RO-<FY>-<NNN>` in creation order and then adding the unique `(annual_plan_id, code)` index.
  **Back up PostgreSQL before upgrading** ([operations.md](operations.md)); no manual SQL step is
  required. Existing ids, commitments, spend and voided items are preserved.
- **Recurring ops templates are new.** Download the CSV/XLSX template for the **Recurring ops** data
  set from either import wizard before the first recurring-ops load. Existing templates for the
  other data sets are unchanged.
- Deployments pinning `STRAPLA_TAG=0.8.1` (or a `sha-` tag) must change it to `0.9.0` (or a new
  `sha-` tag). `:latest` continues to follow `main`, not this tag.
- No API or authentication change.

## Verification

- The release PR passed `verify` (typecheck, lint, copy:guard, Vitest, production build, and the
  foundation + t3 + layout Playwright projects), `build`, `security-gate` (`SECURITY: PASS`),
  CodeQL, dependency review and the image scan.
- The full on-demand regression (`regression.yml`, tier `all`: foundation, t2, t3, succession) was
  dispatched against the release commit before tagging and passed.
- The tag push builds and publishes the multi-arch image; the `0.9.0`, `0.9` and `sha-<shortsha>`
  tags are the release evidence, and the published `sha-<shortsha>` image passed the post-publish
  image scan.

## Known limitations

- The layout guard asserts geometry — dialog centring, input-row alignment, horizontal overflow,
  table fit — not pixels; there is no screenshot-diff baseline.
- Recurring-ops import Category matching is exact and active-only; unknown or deactivated category
  names are row errors by design.
- Currency and minor-unit changes still reinterpret stored integers rather than convert them
  ([ADR-0009](adr/0009-instance-settings.md)); unchanged from 0.8.0.
