# Contributing to Strapla

Thanks for your interest. Strapla is a small, deliberately narrow product: one administrator role, one
deployment model (Docker Compose + PostgreSQL), and money rules that are treated as the core of the
codebase rather than an afterthought. Contributions that respect that shape are welcome.

The `0.x` line is the public beta. While the major version is zero, a minor release may add, change or
remove behaviour; see [`docs/VERSIONING.md`](docs/VERSIONING.md).

## Before you start

- **Open an issue first** for anything larger than a typo. Bugs and feature ideas are tracked as GitHub
  issues; the conventions are in [`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md) and the
  labels in [`docs/agents/triage-labels.md`](docs/agents/triage-labels.md).
- **Use an ADR for a decision, not for a change.** If a change alters a rule the codebase treats as
  settled — money arithmetic, the audit trail, closed-year semantics, the carry-over ledger — add an
  architecture decision record under [`docs/adr/`](docs/adr/) following the existing format.
- **Never report a security problem in a public issue.** Use GitHub's private vulnerability reporting;
  see [`SECURITY.md`](SECURITY.md).

## Local setup

```bash
pnpm install
cp .env.example .env
docker compose up -d db
pnpm db:migrate
pnpm dev
```

Requires Node 24 or later, pnpm 11 and Docker. Full details, the command reference and the end-to-end
database setup are in the [README](README.md#local-development) and
[`docs/REGRESSION.md`](docs/REGRESSION.md).

## What a change must include

| Kind of change | Also update |
| --- | --- |
| Any user-visible behaviour | `CHANGELOG.md` under `## [Unreleased]`, in the existing style |
| A workflow, field, report or screen | [`docs/USER-GUIDE.md`](docs/USER-GUIDE.md) (the in-app Help follows it) |
| A schema change | A generated migration in `drizzle/` (`pnpm db:generate`), committed with the change; [`docs/data-model.md`](docs/data-model.md); and an upgrade note if data must be re-entered |
| A rule or a refusal | A unit test in `src/**/**.test.ts`, and an end-to-end assertion where a user can hit it |
| A new route | A line in the `t3` sweep and, if it mutates, a `t2` spec |
| A security-relevant behaviour | A note in [`docs/agents/security.md`](docs/agents/security.md) if the gate contract changes |

## The pull-request gate

Every pull request runs, and must pass:

- **ci** — typecheck, lint, the copy guard, Vitest, the production build, and the foundation, sweep and
  desktop-geometry Playwright projects.
- **security-gate** — secrets, dependency CVEs, SAST and container/IaC configuration. Only
  `SECURITY: PASS` is green; `ERROR`, `SETUP` and `OFF` are red. The threshold is `medium`.
- **codeql**, **dependency-review** and the blocking **image-scan** of the PR build.

Never merge with a red gate. Waivers live in `ci/` with a reason and an expiry; do not edit a scanner
to go green. The contract is [`docs/agents/security.md`](docs/agents/security.md).

The full regression (`regression.yml`, tier `all`) is dispatched on demand before a release, not on
every pull request — a pull request cannot claim its evidence from `ci`.

## Conventions

- **Money is whole Rupiah integers**, and all money arithmetic lives in `src/domain`, framework-free.
  A rule that lives only in a React component is a bug waiting to happen.
- **Every mutation writes an audit entry in the same transaction.** A new write path without one will
  not be merged.
- **No hard deletes.** Cancellation is a void status with a reason; closed years are corrected, not
  reopened.
- **Copy is part of the product.** The copy guard fails on milestone IDs, hard-coded fiscal years and
  unlisted ADR/BR references in page copy; use the domain vocabulary in
  [`GLOSSARY.md`](GLOSSARY.md).
- **Tests are behavioural.** Financial assertions use the app's own formatting and exact status
  strings; "some page rendered" is not a regression test.
- **Do not add test-only endpoints or authentication bypasses.** A test that needs one is testing the
  wrong thing.

## Commit and pull-request style

- Small, focused commits with an imperative subject line, referencing the issue (`Fix the … (#123)`).
- The pull-request body says what changed, why, and what evidence supports it (test names, run URLs).
- Behaviour changes that alter a workflow include the before/after in the body.

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
