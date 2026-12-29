# Versioning and releases

Strapla uses [Semantic Versioning 2.0.0](https://semver.org/): **MAJOR.MINOR.PATCH**.
This page is the policy and the release checklist. The release history is [CHANGELOG.md](../CHANGELOG.md);
the current release is [v0.10.0](RELEASE-NOTES-0.10.0.md).

## The version line

| Version | Meaning |
| --- | --- |
| `0.y.z` | Public beta. Minor releases may add, change or remove behaviour; `/setup`, data entry and reports are usable, but the API and database schema can still change between minors. |
| `1.0.0` | General availability. Reached when the owner UAT and the host go-live checklist are complete and no open defect blocks the annual cycle. |
| `x.Y.z` (patch) | Backwards-compatible fix. No schema change that requires action beyond the automatic migration, no user-visible workflow change. |
| `x.y.Z` (minor) | Backwards-compatible feature work. New fields, screens or reports; migrations are additive. |
| `X.y.z` (major) | Breaking change. Upgrade notes call it out and a backup is required; at `1.x` this would mean a deliberate compatibility break. |

The 0.x line is the beta by definition: it is not a claim that any particular build is unstable, but it
does mean a minor release may require you to re-check a workflow. Patch releases are the safe update.

## Tags and images

- A release is an **annotated** Git tag `vMAJOR.MINOR.PATCH` on the merge commit of the release PR,
  for example `v0.7.0`.
- The tag push builds the multi-arch image and publishes the SemVer image tags:
  `v0.7.0` → `0.7.0` and `0.7` (image tags carry no `v`).
- `latest` follows the `main` branch, not the newest release; `sha-<shortsha>` is immutable per commit.
- Deployments pin `STRAPLA_TAG` to a release (`0.7.0`) or a `sha-` tag; see
  [operations.md](operations.md).

The legacy calendar-versioned tag `v2026.12.0` (2026-10-26) remains published as `2026.12.0` / `2026.12`
for reproducibility. It is superseded by `v0.5.0` (and then `v0.7.0`) and is not part of the SemVer sequence.

## Release procedure

Do this from a clean `main` checkout, with the [release PR](#the-release-pr) merged and every required
check green. Never tag a red or untested commit.

1. **Prepare** — the release PR has: `package.json` version, the `CHANGELOG.md` entry, the release
   notes (`docs/RELEASE-NOTES-<version>.md`), and any documentation updates. The version in
   `package.json` and the tag must match.
2. **Gate** — `ci`, `security-gate`, `codeql`, `docker`, `image-scan` and dependency review are green
   on the release commit. Dispatch the on-demand regression (`regression.yml`, tier `all`) before a
   release; it must pass. The security contract is [agents/security.md](agents/security.md).
3. **Merge** — merge the release PR to `main` (squash, matching the repository convention). The merge
   commit is the release commit.
4. **Tag** — create the annotated tag on that merge commit and push it:

   ```bash
   git switch main
   git pull --ff-only
   git tag -a v0.7.0 -m "Strapla v0.7.0 (beta)"
   git push origin v0.7.0
   ```

5. **Publish** — the tag push runs the `docker` workflow. Wait for it to finish and confirm the image
   tags exist (`0.7.0`, `0.7`). Then create the GitHub release for the tag from
   `docs/RELEASE-NOTES-<version>.md`:

   ```bash
   gh release create v0.7.0 \
     --title "Strapla v0.7.0 (beta)" \
     --notes-file docs/RELEASE-NOTES-0.7.0.md \
     --prerelease
   ```

   While the `0.x` line is the supported line, releases are published as **normal releases**, not
   pre-releases: there is no GA release for them to be pre-relative to, and marking them
   `--prerelease` would leave GitHub's "Latest release" pointing at an older build. Reserve
   `--prerelease` for a build that genuinely must not be presented as the newest supported release
   (for example a one-off release candidate before a major version).
6. **Verify** — pull the published image on a host (or run it locally) and check `/healthz`, sign-in,
   the header version (`0.7.0 · <commit>`) and the migrations line in the container logs.
7. **Announce** — share the release notes with the owner/directors, and note the pinned image tag.

## The release PR

A release PR contains only release preparation — no feature work — so the tag points at a commit
whose diff is exactly what the release notes describe:

- `package.json` → the new `version`.
- `CHANGELOG.md` → the new version section, dated, with every user-visible change and its PR.
- `docs/RELEASE-NOTES-<version>.md` → the release body (scope, upgrades, limitations, evidence).
- documentation updates that would otherwise be stale on release day (user guide, README, operations).

The pull request body links the regression run, the security-gate result and the changelog section.

## Patch and hotfix releases

1. Branch from the release tag (`fix/<short-name>`), make the smallest fix and add a test.
2. Update `CHANGELOG.md` under a new patch version (for example `0.5.1`) and `package.json`.
3. Run the same PR gate as a normal change; merge to `main`.
4. Tag `v0.5.1` on the merge commit and publish it as a normal release (not a pre-release).
5. Deployments that pin `0.7.0` must change `STRAPLA_TAG`; say so in the release notes.

## Database changes

Migrations are forward-only and run automatically when the container starts. A release that adds a
migration must:

- mention it in the release notes and call out any behaviour change it enables;
- take a backup before upgrading production ([operations.md](operations.md));
- not require a manual SQL step — if one is ever required, it is a release blocker, not a note.

The tree carries migrations `0000`–`0017`. `v2026.12.0` stopped at `0004`; `v0.5.0` added `0005`–
`0009` (`0005_opening_balance_reconciliation`, `0006_chief_smasher`, `0007_cold_ghost_rider`,
`0008_foamy_ken_ellis`, `0009_gigantic_dark_phoenix`); v0.7.0 adds `0010`–`0014` for budget revisions
and the per-component envelope split (ADR-0006 §4–5), the carry-over ledger and close snapshots
(ADR-0006 §2–3), their target index, and the reason-check/cache repair; v0.8.0 adds `0015`
(`0015_faithful_captain_stacy`) for the optional singleton `instance_settings` table; v0.8.1 adds
no migration; v0.9.0 adds `0016` (`0016_married_saracen`) for the recurring ops code backfill and
its unique index; v0.10.0 adds `0017` (`0017_annual_program_owner`) for the nullable annual program
owner. Migration `0010` **drops**
the single per-component envelope and prior-consumption columns; upgrading deployments must re-enter
those figures (procedure in [operations.md](operations.md#upgrading-from-v050-the-per-component-si-envelope)).

## Version history

| Version | Date | Status | Notes |
| --- | --- | --- | --- |
| `v0.10.0` | 2026-12-29 | Beta | Annual Program Owner and shared Owner suggestions, recurring ops register table, Division budget and spend report (additive migration `0017`), and the plan-import Continue-to-wiring commit fix. |
| `v0.9.0` | 2026-12-26 | Beta | Recurring ops codes and CSV/XLSX import on both import surfaces (migration `0016`), form-row input alignment, large XLSX imports over the 1 MB Server Action limit, dependency/security refresh and the image-scan base cache fix. |
| `v0.8.1` | 2026-12-14 | Beta | Dialog centring and the desktop width model, the geometry guard that keeps them honest, and the dependency refresh that removed two transitive advisories. No migration. |
| `v0.8.0` | 2026-12-03 | Beta | Plan-data import wizard, generic copy with an enforced guard, instance time zone/currency settings, and the table-first plan registers. Migration `0015` is additive. |
| `v0.7.0` | 2026-11-30 | Beta | Budget revisions and the per-component envelope, the carry-over ledger and close snapshots, closed-year audited corrections, plan succession and the final close, administrator-managed spend categories, the recurring plan-data import, and the spend-category usage fix. |
| `0.6.0` | — | Not released | The 0.5.0 successor was numbered 0.7.0; no 0.6.0 build, tag or image was ever published. |
| `v0.5.0` | 2026-11-22 | Beta | First SemVer release: execution and settlement (including post-close treatment), year close and multi-year, dashboard/insight, opening-balance import wizard, custom fields, regression suite and security hardening. |
| `v2026.12.0` | 2026-10-26 | Legacy | First release, calendar versioning. Plan, funding, administration and platform. Superseded by v0.5.0. |
