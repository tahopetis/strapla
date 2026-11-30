## Summary

<!-- What changes, and why? Link the issue: Closes #123. -->

## What changed

<!-- Bullet the behaviour, screens, rules or refusals. For a money rule, state the before and after. -->

## Test evidence

<!-- Name the tests that pin this, and any run URL. A pull request cannot claim the full regression from ci. -->

- [ ] `pnpm typecheck` · `pnpm lint` · `pnpm copy:guard` · `pnpm test`
- [ ] Added or updated a unit test for every rule change
- [ ] Added or updated an end-to-end test where a user can reach the behaviour
- [ ] Migration generated and committed, if the schema changed

## Documentation

- [ ] `CHANGELOG.md` under `## [Unreleased]`
- [ ] `docs/USER-GUIDE.md` for a user-visible workflow change
- [ ] `docs/data-model.md` for a schema change
- [ ] An ADR for a rule change, in `docs/adr/`

## Security

- [ ] No secrets, credentials or real financial data in the diff
- [ ] The security gate is green (`SECURITY: PASS`); no scanner was edited to go green
- [ ] Waivers, if any, are in `ci/` with a reason and an expiry
