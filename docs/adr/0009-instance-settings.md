# ADR-0009: Instance settings for time zone and currency

- **Status:** Accepted
- **Date:** 2026-12-01
- **Deciders:** Portfolio owner, engineering lead
- **Related:** [ADR-0003](0003-funding-and-settlement.md), [Data model](../data-model.md), [GLOSSARY](../../GLOSSARY.md), issue #131

## Context

Strapla is a generic product, but the instance locale was compiled in: dates were formatted in
`Asia/Jakarta`, money was formatted as whole Rupiah (`Rp 1.234.567`), and the XLSX export declared
`IDR`. A self-hoster outside Indonesia could not use the product without editing source. At the same
time ADR-0003 fixed every amount as a whole-Rupiah integer, and the stored data must survive the
change unchanged.

## Decision

### 1. One settings row, optional

A singleton `instance_settings` row holds the IANA time zone, the number locale, the ISO 4217
currency code and the currency's minor unit (0–3 decimal places). A fresh installation has no row
and runs on the defaults `Asia/Jakarta`, `id-ID`, `IDR`, `0` — the values the product shipped with.
The defaults live in `src/domain/instance-settings.ts` and are also the column defaults, so the two
cannot disagree.

### 2. Money is a minor-unit integer

Every stored monetary value remains a safe integer, now interpreted as the currency's **minor unit**.
Formatting divides by `10 ** minorUnits`; the default `minorUnits = 0` makes every existing row a
whole Rupiah amount, exactly as before. A two-decimal currency therefore stores cents in the same
columns. Input keeps taking the digit string the app always took, interpreted in that same minor
unit, so no column, constraint or amount changes and no data migration runs.

Changing the currency or minor unit does not convert stored figures — it reinterprets them. The
settings screen states that consequence. An instance that already holds data keeps its currency, or
starts a new database; there is no per-row conversion and no attempt to guess intent.

### 3. Presentation, not domain

Random arithmetic (`remaining`, `unallocatedBudget`, `sumRupiah`) stays currency-neutral integer
arithmetic. Formatting and parsing take the settings explicitly, and the modules stay framework-free
so tests and headless tooling use the defaults. The signed-in shell loads the settings once per
request and provides them to client components; server pages pass the time zone explicitly. No
component reads the database on its own, and no request-global mutable state is used.

### 4. Validation asks the runtime

An unknown IANA zone, locale or ISO currency is refused before it can be written, using `Intl`'s own
catalogue. A bad setting would otherwise make every page throw, so it cannot reach the database.

## Consequences

- Fresh instances are configurable from Administration → Instance settings; no source edit.
- Existing data stays exactly valid under the defaults; a non-default currency is chosen before data
  is entered (or starts a new instance).
- Money formatting now depends on the configured locale and the runtime's ICU data rather than a
  hand-rolled formatter. The committed tests pin the default `Rp 1.234.567` output and a
  `USD`/`en-US` example, so a host with a reduced ICU build fails loudly in CI rather than silently
  rendering a different format.
- The plan-data and opening-balance templates carry currency-neutral amount headers; amounts are
  entered in the instance currency's minor unit.
