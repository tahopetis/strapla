# Documentation

The documentation set for Strapla. Start with the [README](../README.md) for what the product is and
how to run it; use this page to find the rest.

## Product and domain

| Document | What it covers |
| --- | --- |
| [`CHARTER.md`](CHARTER.md) | The project and product charter: problem, vision, scope, business rules, success criteria, milestones, risks |
| [`../GLOSSARY.md`](../GLOSSARY.md) | The domain vocabulary: BR-1…BR-24, funding, close and settlement terms |
| [`agents/domain.md`](agents/domain.md) | Where the domain vocabulary and decisions live, and how to change them |
| [`archive/`](archive/) | Superseded planning artifacts, kept as a dated record — not maintained |

## Architecture and data

| Document | What it covers |
| --- | --- |
| [`adr/`](adr/) | Architecture decision records 0001–0008: stack, authentication and deployment, funding and settlement, audit and roles, CodeQL merge protection, carry-in and budget revisions, closed-year corrections, plan succession |
| [`data-model.md`](data-model.md) | Tables, enumerations, the ERD, and which figures are stored versus derived |

## Using Strapla

| Document | What it covers |
| --- | --- |
| [`USER-GUIDE.md`](USER-GUIDE.md) | The administrator's guide — also reachable in-app as **Help** |

## Operating it

| Document | What it covers |
| --- | --- |
| [`operations.md`](operations.md) | Deployment, configuration, backup and restore, upgrades (including the v0.5.0 → 0.7.0 envelope split), TLS, logs |
| [`GO-LIVE-CHECKLIST.md`](GO-LIVE-CHECKLIST.md) | Everything to verify before the first production deployment |
| [`OPENING-BALANCE-LOAD.md`](OPENING-BALANCE-LOAD.md) | Loading the pre-app figures and reconciling the control totals |
| [`../SECURITY.md`](../SECURITY.md) | Vulnerability reporting |
| [`agents/security.md`](agents/security.md) | The security-gate contract: merge protection, waivers, image scanning |

## Quality and acceptance

| Document | What it covers |
| --- | --- |
| [`REGRESSION.md`](REGRESSION.md) | The Playwright regression: tiers, how to run it, coverage map, known gaps |
| [`UAT-PLAN.md`](UAT-PLAN.md) | The owner's acceptance scenarios (UAT-01…UAT-25) and sign-off |

## Releases

| Document | What it covers |
| --- | --- |
| [`../CHANGELOG.md`](../CHANGELOG.md) | Every release, newest first |
| [`VERSIONING.md`](VERSIONING.md) | SemVer policy, the release checklist, patch and hotfix procedure |
| [GitHub Releases](https://github.com/tahopetis/strapla/releases) | Every tagged release, whose body is published from `docs/RELEASE-NOTES-<version>.md` |

## Working agreements

| Document | What it covers |
| --- | --- |
| [`agents/issue-tracker.md`](agents/issue-tracker.md) | How issues and specs are tracked (GitHub issues, `gh-api` on the Android host) |
| [`agents/triage-labels.md`](agents/triage-labels.md) | The canonical triage labels |
| [`agents/domain.md`](agents/domain.md) | The single-context layout: glossary and ADRs at the repo root |

The root [`AGENTS.md`](../AGENTS.md) is the working agreement for agents and contributors: environment
facts, the issue-tracker and domain conventions, and the security contract.
