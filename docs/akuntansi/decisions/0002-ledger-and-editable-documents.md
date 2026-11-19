# 0002: One ledger table, re-posting on edit, balances computed

Date: 2026-11-19. Status: accepted.

## Context

Every feature (journals, invoices, payments, bank transactions, inventory) changes account balances. We must choose where balances live, how documents produce entries, and what happens when a posted document is edited or deleted.

Bigcapital keeps one `accounts_transactions` table keyed by `reference_type`/`reference_id`, stores running balances on accounts and contacts, allows editing posted documents (it deletes the old entries and writes new ones), and computes inventory costs in background jobs.

Our database is SQLite inside one Durable Object: single-threaded, so a write method without `await` is atomic and isolated, and the volume of a small business (tens of thousands of entries a year) sums quickly with the right index.

## Decision

1. One table, `ledger_entries(id, source_type, source_id, line_no, date, account_id, contact_id, item_id, quantity, debit, credit, fx_debit, fx_credit, currency_code, exchange_rate, memo)`, indexes on `(account_id, date)`, `(contact_id, date)`, `(source_type, source_id)`, `(date)`.
2. Only `ledger/posting.ts` writes it: `postEntries(sql, source, entries)` validates and replaces all entries of the source; `unpostEntries(sql, source)` removes them. Other plugins import these functions in their `server.ts`; they never touch the table.
3. Balances are computed (`SUM(debit - credit)` with the index), not stored. If a report gets slow, add a monthly summary table maintained by posting, as an optimization with a test that it equals the sum.
4. Posted documents can be edited and deleted, like Bigcapital: the write re-posts or unposts in the same method. Limits: lock date, books start date, and dependents (payments applied, credits applied, stock).
5. Drafts never post. "Void" is not in the first phases; F9's audit log records edits and deletions instead.

## Alternatives considered

- **Immutable posted documents (reverse and re-create).** Stricter audit trail, but heavier for small businesses that fix typos, and different from the reference UX. The audit log in F9 gives the trail without the friction.
- **Stored balances on accounts and contacts.** Faster reads, but two sources of truth that can drift, and every posting path must update them. Not needed at this scale.
- **A journal-header table plus lines for every source.** Duplicates each document's header; the source document already is the header.

## Consequences

- Any feature that posts is a set of pure functions "document → entries" that can be unit-tested without the database, plus one call to `postEntries`.
- The trial balance and the balance sheet check (AC-01, AC-03) can run after every test that posts.
- Inventory average cost (F7) must recompute later sales' cost of goods sold when an earlier purchase changes; F7 decides how (ADR to be written then).
