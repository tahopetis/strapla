# Strapla

**IT portfolio management: plan it, fund it, execute it, spend it, and report it in one place.**

[![ci](https://github.com/tahopetis/strapla/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/tahopetis/strapla/actions/workflows/ci.yml)
[![security-gate](https://github.com/tahopetis/strapla/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/tahopetis/strapla/actions/workflows/security.yml)
[![codeql](https://github.com/tahopetis/strapla/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/tahopetis/strapla/actions/workflows/codeql.yml)
[![image-scan](https://github.com/tahopetis/strapla/actions/workflows/image-scan.yml/badge.svg?branch=main)](https://github.com/tahopetis/strapla/actions/workflows/image-scan.yml)
[![release](https://img.shields.io/github/v/release/tahopetis/strapla?include_prereleases&label=release)](https://github.com/tahopetis/strapla/releases)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Strapla is the single source of truth for a five-year IT portfolio. The plan is funded top-down —
strategic initiative envelope, then annual program budget, then project-year allocation — and every
Rupiah of commitment and spend is attributable to the project, program, initiative and fiscal year it
belongs to. Money crosses fiscal years on an append-only ledger, not in a spreadsheet.

It is built for the people who run the portfolio, not for a procurement suite: one administrator role,
forms that fit the way the plan is actually reviewed, and reports finance can export to CSV/XLSX or
print.

- **Public beta.** The `0.x` line is the supported beta: a minor release may add, change or remove
  behaviour (see [versioning](docs/VERSIONING.md)). The newest release is the one on the badge above;
  every release and its notes are listed in the [changelog](CHANGELOG.md) and on
  [GitHub Releases](https://github.com/tahopetis/strapla/releases).
- **Self-hosted.** One Docker Compose stack: the app, PostgreSQL 18 and a nightly backup container.
  Multi-arch images (`linux/amd64`, `linux/arm64`) are published to public GHCR.
- **Auditable by construction.** Every mutation writes an audit entry in the same transaction. There
  are no hard deletes: cancellation is a void with a reason, and a closed year is corrected through a
  reasoned, audited correction path.

## What it does

| Area | Capabilities |
| --- | --- |
| **Plan** | Five-year strategic plan and initiatives with per-component envelopes; annual plans; annual programs with continuation threads; projects with ijin prinsip, submitted price and final deal price; recurring operations; project-year allocations with a full-life view |
| **Fund** | Top-down allocation against available budget at every level; BR-2/BR-7/BR-8/BR-9/BR-18 funding flags; in-year budget revisions (`REV-<FY>-<nnn>`) with signed per-component lines and decision references; effective budget = initial + posted deltas |
| **Execute** | Commitments, spend entries and partial or full settlement — including prior-year opening settlement, cross-year settlement and post-close settlement with an explicit treatment per transaction |
| **Close** | Year close with carry-over: a per-entity, per-component close snapshot; an append-only carry-over ledger as the single source of carry-in; typed zero carry and reasoned partial carry; the end-year **final close**; read-only closed-year reports with corrections markers |
| **Multi-year** | Program continuation and carry-in provenance; closed-year locks with the audited **Correct record** path; strategic plan succession — archive a finished plan and create its successor |
| **Data in** | Opening-balance import (CSV/XLSX) with control totals and a signed-off reconciliation; recurring plan-data import for a new fiscal year (programs, projects, allocations) that is create-only and all-or-nothing |
| **Insight** | Five reports (annual plan, budget vs actual, project register, SI five-year, division budget and spend) with CSV/XLSX exports, print views, custom-field columns and filters; portfolio dashboard; audit search |
| **Admin** | Administrator accounts and sessions, custom fields per entity, spend categories, audit trail, in-app help |

## Architecture

```mermaid
flowchart LR
  B["Browser<br/>React 19 · App Router"] --> N["Next.js 16 server<br/>RSC · server actions · route handlers"]
  N --> D["src/domain<br/>pure money and funding rules"]
  N --> S["src/server<br/>auth · sessions · audit · actions"]
  S --> P[("PostgreSQL 18<br/>Drizzle ORM · forward-only migrations")]
  D -.unit tested.-> V["Vitest"]
  B -.end-to-end.-> E["Playwright"]
```

- **One deployment unit.** The Next.js app talks to PostgreSQL through Drizzle; migrations run on
  container start (`scripts/migrate.mjs`), so an upgrade is a pull and a restart.
- **Money is whole Rupiah integers** and all arithmetic lives in `src/domain`, framework-free and unit
  tested. `src/lib` holds formatting and the CSV/XLSX adapters; `src/server` holds authentication,
  sessions, the audit trail and the server actions.
- **The database is the ledger of record.** Carry-in is derived from `carry_over_entries`, closed-year
  figures are frozen in `close_snapshots`, and the `carry_in_*` columns are guarded caches of the
  ledger rather than independent inputs.

```mermaid
flowchart TD
  SI["Strategic initiative<br/>capex / opex envelope"] --> PROG["Annual program budget<br/>initial + revisions"]
  PROG --> ALLOC["Project-year allocation<br/>capex / opex"]
  ALLOC --> COMMIT["Commitments"]
  COMMIT --> SPEND["Spend entries + settlement"]
  SPEND --> REM["Remaining = allocation + carry-in<br/>− open commitments − spend"]
  ALLOC --> SNAP["Close snapshot<br/>available = carried + not carried"]
  SNAP --> LEDGER[("carry-over ledger")]
  LEDGER --> NEXT["Next year's carry-in<br/>(program / allocation)"]
  NEXT --> PROG
```

## Quick start

With Docker and Docker Compose installed:

```bash
curl -fsSLO https://raw.githubusercontent.com/tahopetis/strapla/main/docker-compose.yml
cat > .env <<'EOF'
POSTGRES_PASSWORD=change-me
APP_BASE_URL=http://localhost:3000
STRAPLA_TAG=<version>   # the newest release, from the badge above
EOF
docker compose pull app
docker compose up -d
```

Then open <http://localhost:3000>. On a fresh database `/setup` creates the first administrator; it is
unavailable once an account exists. `GET /healthz` reports the app and database status and backs the
container health check.

To update a deployment to the newest published image (Compose reuses a cached image and will not pull
by itself):

```bash
docker compose pull app
docker compose up -d --force-recreate app
```

Set `STRAPLA_TAG` to a release (`0.7.0`) or a `sha-<commit>` tag to pin. The running build is shown in
the app header as *version · commit*.

## Local development

Requires **Node 24 or later** (CI and the container use Node 26 LTS), **pnpm 11** and **Docker**.

```bash
pnpm install
cp .env.example .env          # adjust DATABASE_URL if needed
docker compose up -d db       # PostgreSQL 18 on localhost:5432
pnpm db:migrate               # apply the committed migrations
pnpm dev                      # http://localhost:3000
```

### Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and start |
| `pnpm typecheck` / `pnpm lint` | TypeScript (no emit) and ESLint |
| `pnpm copy:guard` | Fails on milestone IDs, hard-coded fiscal years and unlisted ADR/BR references in page copy |
| `pnpm test` | Vitest unit tests (domain, import/export, server-action suites) |
| `pnpm e2e` | Playwright end-to-end suite (needs a fresh, migrated database — see [regression](docs/REGRESSION.md)) |
| `pnpm db:generate` / `pnpm db:migrate` | Generate a migration from the schema / apply pending migrations |
| `pnpm opening:template <data-set> --closing-fiscal-year <year>` | Opening-balance import template (CSV/XLSX) |
| `pnpm opening:validate <data-set> <file>` | Dry-run an opening-balance import file (no writes) |

### Database changes

When the Drizzle schema in `src/db/schema.ts` changes, run `pnpm db:generate` to create a migration in
`drizzle/`, commit it with the change, and confirm the app still migrates from an empty database.
Migrations are forward-only and run automatically at container start.

## Testing

- **Unit and action tests** — `pnpm test`. Pure domain rules, import parsers and loaders, carry-ledger
  invariants and the server-action suites.
- **End-to-end** — `pnpm e2e` drives the real app against a fresh database in four Playwright
  projects: the foundation journey (`t1`), the rule specs (`t2`), a read-only sweep of every route
  (`t3`) and the plan-succession journey (`t4`, always last). See [`docs/REGRESSION.md`](docs/REGRESSION.md).
- **CI** runs typecheck, lint, the copy guard, unit tests, the production build, the security gate and
  the foundation and sweep projects on every pull request. The **full regression** is dispatched on
  demand before a release: `gh workflow run regression.yml -f tier=all`.

## Security

Every pull request and push runs a closed-by-default security gate (secrets, dependency CVEs, SAST,
container/IaC configuration) beside CodeQL, dependency review and a blocking Trivy scan of the
container image. Findings at medium and above block a merge; waivers live in `ci/` with a reason and
an expiry. GitHub secret scanning and push protection are enabled on the repository.

The contract — gate semantics, merge protection, waiver policy — is
[`docs/agents/security.md`](docs/agents/security.md). To report a vulnerability, use GitHub's private
vulnerability reporting ([`SECURITY.md`](SECURITY.md)); do not open a public issue.

## Operations

Deployment, the backup/restore drill, upgrade and rollback procedures, and the go-live checklist are
in [`docs/operations.md`](docs/operations.md) and
[`docs/GO-LIVE-CHECKLIST.md`](docs/GO-LIVE-CHECKLIST.md).

## Project status

All planned milestones are complete; the `0.x` line is the public beta and `1.0.0` marks general
availability once owner UAT and the go-live checklist are signed off.

| Milestone | State |
| --- | --- |
| **M0 Skeleton** | Done: stack, authentication and sessions, audit plumbing, CI, container images, deployment and restore drill |
| **M1 Plan** | Done: strategic plan and initiatives, annual plans, programs with continuation, projects with ijin prinsip, recurring ops, opening balances, end-to-end journey |
| **M2 Funding** | Done: project-year allocations, balances and flags, pricing chain and contract value, reports with CSV/XLSX and print |
| **M2.5 Insight** | Done: administrator accounts, audit trail, UAT plan, opening-balance load, go-live checklist |
| **M3 Execution** | Done: commitments, spend and settlement — partial, cross-year, prior-year opening and post-close treatment |
| **M4 Multi-year** | Done: year close and carry-over ledger, closed-year locks and audited corrections, program threads |
| **M5 Insight** | Done: portfolio dashboard, audit search, reporting polish |

Work delivered after M5 (ADR-0006, ADR-0007, ADR-0008): in-year budget revisions and the per-component
envelope, the carry-over ledger and close snapshots, closed-year audited corrections, administrator-
managed spend categories, the recurring plan-data import, and strategic plan succession with the
end-year final close.

## Documentation

| Document | What it covers |
| --- | --- |
| [`docs/CHARTER.md`](docs/CHARTER.md) | The project and product charter: problem, scope, rules, milestones |
| [`GLOSSARY.md`](GLOSSARY.md) | The domain vocabulary (BR-1…BR-24, funding and close terms) |
| [`docs/adr/`](docs/adr/) | Architecture decision records 0001–0008: stack, authentication and deployment, funding and settlement, audit and roles, CodeQL merge protection, carry-in and revisions, corrections, succession |
| [`docs/data-model.md`](docs/data-model.md) | Tables, enumerations and the derived-vs-stored rules |
| [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) | The administrator's guide, also available in-app as **Help** |
| [`docs/REGRESSION.md`](docs/REGRESSION.md) | The Playwright regression: tiers, coverage map, known gaps |
| [`docs/VERSIONING.md`](docs/VERSIONING.md) | SemVer policy, release checklist, hotfix procedure |
| [`CHANGELOG.md`](CHANGELOG.md) · [GitHub Releases](https://github.com/tahopetis/strapla/releases) | The release history, and the published release notes for every tag |
| [`docs/operations.md`](docs/operations.md) | Deployment, backup/restore, upgrades, troubleshooting |
| [`docs/GO-LIVE-CHECKLIST.md`](docs/GO-LIVE-CHECKLIST.md) · [`docs/UAT-PLAN.md`](docs/UAT-PLAN.md) | Production go-live and acceptance |
| [`docs/OPENING-BALANCE-LOAD.md`](docs/OPENING-BALANCE-LOAD.md) | Loading and reconciling the pre-app figures |
| [`docs/agents/`](docs/agents/) | Working agreements: issue tracker, triage labels, domain docs, security |

## Contributing

Contributions are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) first: it describes the local
setup, the pull-request gate, the test expectations and the documentation that must move with a
behaviour change. Security issues go through [`SECURITY.md`](SECURITY.md), never a public issue.

## License

MIT — see [`LICENSE`](LICENSE).
