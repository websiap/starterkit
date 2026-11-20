# F8 Multi-currency

Goal: invoices, bills, payments, contacts, and bank accounts in foreign currencies, converted to the base currency at the document's rate, with realized and unrealized exchange differences. The data already carries both amounts (ADR 0001); this phase opens the UI and adds the rules.

Status: outline. Refine with the user before starting. Needs F5 (foreign bank accounts) and ideally F7.

## Data (`ledger` plugin)

- `ledger_000N_exchange_rates`: `exchange_rates(currency_code, date, rate TEXT, source 'manual', created_by, created_at)`, unique `(currency_code, date)`.
- `ledger_000N_revaluations`: `revaluations(id, number, date, currency_code, rate, memo, version, ...)` posting a journal per affected account or contact.

## Rules

- Activate a currency in Settings; base currency stays fixed (R-MONEY-6).
- A contact may have a default currency; its documents default to it; a contact's receivable or payable is tracked per currency (entries carry `currency_code`), and its balance is shown in each currency.
- A cash or bank account may be in a foreign currency; only transactions in that currency post to it (transfers between currencies take two amounts and derive the rate).
- Documents in a foreign currency take a rate: suggested from the latest rate on or before the date, editable, required.
- Realized gain/loss: when a payment (rate P) settles an invoice (rate I), the base difference `fx_amount × (P − I)` posts to Laba/Rugi Selisih Kurs inside the payment's posting. Same for bills, credit notes, refunds.
- Unrealized: a revaluation at a date and rate re-values open foreign receivables, payables, and foreign bank balances, posting the difference to Laba/Rugi Selisih Kurs; it is dated and can be reversed automatically on the next day (option).
- Stock costs (F7) take a foreign bill's or vendor credit's base amounts; an exchange difference never changes an item's value.
- Reports stay in the base currency; the general ledger and contact statements show the foreign amount column when the account or contact is in a foreign currency.

## Screens

- **Pengaturan → Mata uang**: list with active switch and precision; **Kurs**: list per currency and date, add and edit, paste import (`tanggal, mata uang, kurs`).
- Document forms: currency picker (enabled), rate field with "1 USD = Rp …" text, totals in both currencies.
- **Akuntansi → Revaluasi kurs**: form with preview of each affected balance.

## Steps

- [ ] S1 currencies settings, exchange rates (migration, RPC, paste), rate suggestion.
- [ ] S2 unlock foreign currency in contracts and forms for sales and purchases; tests that postings balance after rounding.
- [ ] S3 foreign bank accounts and cross-currency transfers.
- [ ] S4 realized gain/loss on payments, credits, refunds; tests with rates up and down.
- [ ] S5 revaluation; tests.
- [ ] S6 reports and statements with foreign columns.
- [ ] Manual pass in the browser, desktop and 360 px.

## Acceptance criteria

- AC-F8-01 Invoice USD 100 at 15,000 paid at 15,500: receivable for that invoice ends at zero in both currencies and Rp 50,000 gain is posted.
- AC-F8-02 A foreign bank account's foreign balance equals the sum of its `fx_debit − fx_credit`.
- AC-F8-03 Every foreign-currency posting balances in base after rounding (property test over random rates and precisions).

## Log
