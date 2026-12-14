# Strapla 0.8.1 — release notes

| Field | Value |
| --- | --- |
| Release | 0.8.1 — beta |
| Status | Beta (the `0.x` line; 1.0.0 marks general availability) |
| Release date | 2026-12-14 |
| Previous release | [0.8.0](https://github.com/tahopetis/strapla/releases/tag/v0.8.0) (2026-12-03) |
| Deployment | Docker Compose: app + PostgreSQL 18 + nightly backup; public GHCR |
| Release image | `ghcr.io/tahopetis/strapla:0.8.1` and `:0.8` on the `v0.8.1` tag push, multi-arch `linux/amd64` + `linux/arm64`; `:latest` follows `main`; `:sha-<shortsha>` is immutable per commit |
| Docs | [Changelog](https://github.com/tahopetis/strapla/blob/main/CHANGELOG.md) · [User guide](https://github.com/tahopetis/strapla/blob/main/docs/USER-GUIDE.md) · [Operations](https://github.com/tahopetis/strapla/blob/main/docs/operations.md) · [UI standard](https://github.com/tahopetis/strapla/blob/main/docs/UI-STANDARD.md) · [Regression](https://github.com/tahopetis/strapla/blob/main/docs/REGRESSION.md) · [Versioning](https://github.com/tahopetis/strapla/blob/main/docs/VERSIONING.md) |

## Why this release

Per [VERSIONING.md](VERSIONING.md) this is a **patch**: no new fields, screens or reports, no schema
change, no workflow change. It carries one defect fix and the dependency refresh that followed it.

The defect was quiet and universal: **every dialog in the application opened in the top-left corner of
the screen**, with the page dimmed behind it. All 22 add, edit and confirmation dialogs were affected,
because they share two primitives and those two primitives lost the one declaration that centres a
native `<dialog>`. Nothing in the test suite could see it — the suite ran a single viewport and asked
only whether text was visible.

The rest of the window is dependency work: two transitive advisories removed, and `next`,
`eslint-config-next`, `@playwright/test` and `postgres` brought to their current patch lines.

## Highlights

**Dialogs are centred again, and the desktop layout uses the width it has** (#144)
- One rule in `globals.css` restores the margin Tailwind's preflight had zeroed. The fix is one
  declaration for all 22 dialogs, not a per-dialog change.
- The shell has one width owner: 1280 at every size, 1536 on a display that can use it, shared by the
  header, the body and the loading skeleton. The header can no longer drift from the body's edges.
- **Plan versus execution** has its own full row, so seven Rupiah columns stop clipping a header
  mid-word inside a half-width card. The ten stat cards became eight money figures plus a two-card
  status row, and **in-app spend** and **fiscal-year commitments** gained the sub-line they lacked.
- Below 1024px the sidebar becomes a scrollable tab row instead of leaving a 390px screen about 126px
  of page.
- A new `e2e/layout.spec.ts` asserts the geometry at 1366, 1440 and 1920 on every pull request, and
  [UI-STANDARD.md](UI-STANDARD.md) records the rules so the next screen conforms instead of drifting.

**Two transitive advisories removed** (#146)
- `unzipper` 0.10.14 (CVE-2026-59972, high — Zip Slip) and `glob` 7.2.3 (CVE-2026-144291, medium —
  ignore-pattern bypass) reached the tree through `exceljs`, which is already the newest release. Both
  are overridden to their patched lines; `pnpm audit` now reports no known vulnerabilities.

**Dependencies at their current patch lines** (#142, #143, #147)
- `next` and `eslint-config-next` 16.4.6 → 16.5.0, `@playwright/test` 1.65.1 → 1.65.2, `postgres`
  4.1.1 → 4.2.0. The framework minor was proved by the full regression before it merged.

## Upgrade notes

- **No migration.** v0.8.1 adds no schema change; an existing 0.8.0 instance upgrades by pulling the
  new image. The tree still carries migrations `0000`–`0015`, all applied automatically on start.
- **No workflow or API change.** Every screen, field, report and refusal behaves as it did in 0.8.0,
  except that dialogs now appear centred and the dashboard composes differently on a wide display.
- Deployments pinning `STRAPLA_TAG=0.8.0` (or a `sha-` tag) must change it to `0.8.1` (or a new
  `sha-` tag) to receive this build. A deployment floating on `:0.8` moves with the tag automatically.
- `latest` continues to follow `main`, not this tag.

## Verification

- The release PR passed `verify` (typecheck, lint, copy:guard, Vitest, production build, and the
  foundation + t3 + layout Playwright projects), `build`, `security-gate` (`SECURITY: PASS`), CodeQL,
  dependency review and the image scan.
- The full on-demand regression (`regression.yml`, tier `all`: foundation, t2, t3, succession — 80
  tests) was dispatched against the release commit before tagging. The same tier was run on the
  framework bump before it merged, which is what caught a `t2` regression that `ci` does not cover.
- The tag push builds and publishes the multi-arch image; the `0.8.1`, `0.8` and `sha-<shortsha>` tags
  are the release evidence.

## Known limitations

- The layout guard asserts geometry — dialog centring, horizontal overflow, table fit — not pixels.
  There is no screenshot-diff baseline, so a purely visual regression in colour or type would still
  pass.
- Screenshots for a human review are not produced by CI; the geometry assertions are the evidence.
- Currency and minor-unit changes still reinterpret stored integers rather than convert them
  ([ADR-0009](adr/0009-instance-settings.md)); unchanged from 0.8.0.
