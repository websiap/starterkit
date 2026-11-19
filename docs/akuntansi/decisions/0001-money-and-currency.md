# 0001: Integer money, and two amounts on every entry from the first migration

Date: 2026-11-19. Status: accepted.

## Context

The books start in one currency (IDR), but foreign-currency invoices, bills, and bank accounts are needed later (phase F8). Bigcapital added `exchange_rate` and `currency_code` to its transaction tables two years after launch (migration `add_exchange_rate_to_transactions`), which meant back-filling every row. Our migrations are append-only and every project database keeps its history, so a late change to the ledger shape would be expensive.

Money in JavaScript must not be a float (`0.1 + 0.2`). SQLite has no decimal type.

## Decision

1. Amounts are integers in the minor unit of their currency. `currencies(code, name, symbol, precision, active)` holds the precision (ISO 4217). Quantities are integers in thousandths; percentages in hundredths of a percent.
2. Every source (document header, manual journal) has `currency_code` and `exchange_rate`. The rate is a TEXT decimal (up to 10 decimals, `'1'` for the base currency) meaning "one unit of the source currency in base units".
3. Every ledger entry has `debit`, `credit` (base currency) and `fx_debit`, `fx_credit` (source currency), plus `currency_code` and `exchange_rate` copied from its source.
4. Conversion: `base = round(fx × rate × 10^(base precision − source precision))`, done in `BigInt` with the rate scaled by 10^10, half away from zero. After converting all entries of a source, any difference between base debits and base credits is added to the entry with the largest base amount on the smaller side.
5. Cash and bank accounts have `currency_code` (null means base). Contacts have a default currency (null means base).
6. The base currency is stored once (`ledger_books.base_currency`) and refused to change after the first entry.
7. Until F8 the UI and contracts accept only the base currency. Posting, conversion, and the rounding rule are implemented and unit-tested in F1 anyway.

## Alternatives considered

- **Decimal strings everywhere.** Exact, but every sum in SQL becomes a cast or happens in JavaScript; reports over many entries get slow and error-prone.
- **Store only base amounts now, add foreign amounts in F8.** Cheapest today, but F8 then needs a migration that cannot reconstruct the foreign amounts of existing entries, and the posting API changes shape.
- **Exchange rate as an integer scaled by 10^6.** Simple, but some pairs (IDR→USD as a rate below 0.0001) lose precision; a TEXT decimal parsed into `BigInt` has no such limit.

## Consequences

- Every money input and output goes through `money.ts` helpers (parse, format, convert, allocate). Code that does arithmetic on raw numbers outside them is a review error.
- Ledger rows are a little wider; reports sum one column (`debit - credit`) and never convert.
- F8 is mostly UI, rates, and gain/loss rules, not a data migration.
