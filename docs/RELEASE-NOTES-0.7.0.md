# Strapla 0.7.0 — release notes

| Field | Value |
| --- | --- |
| Release | 0.7.0 — beta |
| Status | Beta (the `0.x` line; 1.0.0 marks general availability) |
| Release date | 2026-11-30 |
| Previous release | [0.5.0](https://github.com/tahopetis/strapla/releases/tag/v0.5.0) (2026-11-22). 0.6.0 was never released; this is the 0.5.0 successor |
| Deployment | Docker Compose: app + PostgreSQL 18 + nightly backup; public GHCR |
| Release image | `ghcr.io/tahopetis/strapla:0.7.0` and `:0.7` on the `v0.7.0` tag push, multi-arch `linux/amd64` + `linux/arm64`; `:latest` follows `main`; `:sha-<shortsha>` is immutable per commit |
| Docs | [Changelog](https://github.com/tahopetis/strapla/blob/main/CHANGELOG.md) · [User guide](https://github.com/tahopetis/strapla/blob/main/docs/USER-GUIDE.md) · [Operations](https://github.com/tahopetis/strapla/blob/main/docs/operations.md) · [Regression](https://github.com/tahopetis/strapla/blob/main/docs/REGRESSION.md) · [Versioning](https://github.com/tahopetis/strapla/blob/main/docs/VERSIONING.md) |

## Why this release

Five deliveries landed after v0.5.0: in-year budget revisions with a per-component envelope (#112,
#114), the carry-over ledger and close snapshots (#113, #115), closed-year audited corrections (#108),
strategic plan succession with the final close (#109), administrator-managed spend categories (#107)
and the recurring plan-data import (#110). Together they complete the ADR-0006 multi-year model: money
now crosses a fiscal year on an append-only ledger, an active budget changes only through a numbered
revision, and a closed year can be corrected without reopening it.

The release also folds in what the release candidate's first full regression found: a live defect on
Administration → Spend categories, where a correlated subquery made every category read *Not used
yet*, and the resulting decision that the full suite runs weekly as well as before a release.

## Highlights

**Budget revisions and the per-component envelope** (#112, #114, ADR-0006 §4–5)
- A numbered, immutable revision (`REV-<FY>-<nnn>`) is the only way to change an active program budget
  or de-allocate an allocation: dated, reasoned, signed per component, with an optional decision
  reference that the plan header shows as *awaiting* until recorded.
- Effective budget = initial + posted deltas, read by availability, remaining, close candidates,
  reports and the dashboard. The switch floor and the no-capex-opex-shift rule are enforced.
- The SI envelope and the prior program budget consumed are held per component, so capex and opex
  never share headroom (BR-2 per component), and the opening control totals split the same way.

**Carry-over ledger and close snapshots** (#113, #115, ADR-0006 §2–3)
- `carry_over_entries` is the single source of carry-in: append-only, one hop of carry-of-carry
  lineage, origin `close`, `opening` or `manual`, each with a reason and actor. The `carry_in_*`
  columns are a guarded cache the ledger service alone writes.
- Every year close writes a per-entity, per-component snapshot (available, carried, not carried with a
  reason) with database-checked invariants; the close receipt, the carry receipt form, the program
  money line and the report columns all read the same ledger.

**Closed-year audited corrections** (#108, ADR-0007)
- Six existing record types accept reasoned, in-place corrections after their fiscal year closes,
  audited as `correction` rather than `update`, with a **Correct record** affordance that keeps the
  form out of the page until pressed. Reports mark corrected rows; the frozen close snapshot stays
  the historical record.

**Strategic plan succession** (#109, ADR-0008)
- One active or draft plan at a time; a plan is archived only when every annual plan under it is
  closed; the end year closes as a **final close** with no carry and no next-year target; the
  successor starts empty after the archived horizon and nothing crosses the boundary. Archived plans
  are final, read-only and navigable.

**Administration and data entry**
- Spend categories are administrator-managed: create, rename, reorder, deactivate and reactivate, with
  usage counts and case-insensitive duplicate refusals; no delete (BR-24) (#107).
- **Import plan data** builds a new draft year — annual programs, new projects and their allocations —
  from CSV/XLSX templates, all-or-nothing, create-only, with one audit entry per data set (#110).

**Quality**
- The regression suite is 69 tests in four Playwright tiers and now runs weekly on `main` beside the
  manual pre-release dispatch; the baseline run found and fixed the spend-category usage defect, and
  the previously unit-only correction saves and the manual carry-in receipt are pinned end-to-end.

## Upgrade notes

Pull the release image and recreate the app container:

```bash
docker compose pull app
docker compose up -d --force-recreate app
```

Pin `STRAPLA_TAG=0.7.0` in `.env` (or a `sha-<commit>` tag). Pulling needs no registry login; the
GHCR package is public. Take a backup before upgrading (`docs/operations.md`).

**Database migrations.** Five migrations run automatically at container start. None needs a manual SQL
step, but `0010` needs data re-entered (below), so capture the old figures **before** pulling.

| Migration | Change |
| --- | --- |
| `0010_adr0006_budget_revisions_envelope_split` | Budget revisions and revision lines; the per-component SI envelope and prior-consumption columns replace the single figure, which is **dropped** |
| `0011_stiff_vertigo` | Revision-line index |
| `0012_adr0006_carry_ledger_close_snapshot` | Carry-over ledger and close snapshots; backfills ledger receipts from the old carry-in columns |
| `0013_adr0006_carry_ledger_target_index` | Carry-over target index |
| `0014_open_doctor_octopus` | Close-snapshot not-carried reason check and the carry-in cache repair |

### Upgrading from 0.5.0: re-enter the per-component envelope

An unsplit envelope figure cannot be divided without inventing money, so `0010` drops the old columns
and starts the split ones at zero. Before switching images, capture each strategic initiative's
`envelope_amount` and `prior_program_budget_used` from the 0.5.0 UI or database, then enter the capex
and opex figures on the initiative form after the upgrade. The same applies to any unaudited
reconciliation control totals. The full procedure, including the capture query, is in
[operations.md](operations.md#upgrading-from-v050-the-per-component-si-envelope).

## Breaking changes

- **The SI envelope is per component.** Migration `0010` drops `strategic_initiatives.envelope_amount`
  and `prior_program_budget_used`; the replacement columns default to zero and must be re-entered.
  This is the one upgrade step in this release and it is manual by design.
- **Carry-in is derived, not typed.** The `carry_in_*` columns are a cache of the ledger; anything that
  wrote them directly (outside the app) is now inconsistent and is repaired by the ledger service.
- **A closed year is not strictly read-only.** Existing records accept reasoned corrections; creates,
  voids, status changes and budget revisions remain blocked.
- 0.6.0 was not released; no upgrade path from a 0.6.0 exists.

## Known limitations

- A malformed dynamic record id renders the styled "Page not found" but the wire status can stay 200
  while the signed-in shell streams (a soft 404); a true status needs a proxy-level check.
- One role only (Administrator); there are no editor or viewer accounts.
- Project documents are links, not uploads.
- The plan-data import is create-only and one load per data set; there is no copy-forward from another
  year, and recurring ops items, commitments and spend are not importable.
- Opening balances exist only for the first strategic plan; a successor starts without them.
- The screenshots under `docs/checkpoints/` date from 2026-10-26 and are historical evidence, not a
  picture of this release; they are refreshed at 1.0.0.
- The accepted regression gaps (plan-data XLSX upload, session replay after a password reset,
  unauthenticated mutation probes, import/export error branches) are recorded in
  [REGRESSION.md](REGRESSION.md#known-gaps) with the reason each can wait.

## Verification evidence

- **Unit and action tests:** 709 tests in 54 files (`pnpm test`), green locally and in `ci`.
- **Full regression:** `regression.yml` tier `all` on the release candidate
  (`test/0.7.0-regression-gaps`, run
  [46383046545](https://github.com/tahopetis/strapla/actions/runs/46383046545)) — foundation, t2, t3
  and succession tiers. The final pass is dispatched on the release commit before the tag, per the
  release checklist.
- **Pull-request gates:** `ci` (typecheck, lint, copy guard, unit tests, build, foundation + sweep),
  `security-gate` (`SECURITY: PASS` at the `medium` threshold), CodeQL merge protection, dependency
  review, and the blocking Trivy image scan of the PR build.
- **Release image:** built by the `docker` workflow on the tag push; verify the `0.7.0` and `0.7` tags
  exist, then check `/healthz`, sign-in, the header version (`0.7.0 · <commit>`) and the migrations
  line in the container log, as in [`operations.md`](operations.md).

## Beta feedback

Please report defects as GitHub issues with the version and commit from the app header. Security
problems go through GitHub's private vulnerability reporting, never a public issue. The issue tracker
conventions are in [`docs/agents/issue-tracker.md`](agents/issue-tracker.md).

## What's next

The 1.0.0 line is reached when the owner's UAT and the go-live checklist are signed off. Immediately
before it: refresh the checkpoint screenshots from the release candidate, re-run the UAT scenarios
UAT-22–UAT-25 that cover this release, and close the remaining accepted regression gaps where the cost
is justified.
