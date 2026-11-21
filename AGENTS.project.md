# Project notes: akuntansi

Small-business accounting (double-entry books, sales, purchases, banking, reports, inventory) on the starter. One deployment holds the books of one business; there is no multi-tenancy.

Read in this order: [docs/akuntansi/HANDOFF.md](docs/akuntansi/HANDOFF.md) (where the work stands), this file, [docs/akuntansi/SPEC.md](docs/akuntansi/SPEC.md), [docs/akuntansi/PLAN.md](docs/akuntansi/PLAN.md), then the current phase file in `docs/akuntansi/phases/`. Decisions with their reasons: `docs/akuntansi/decisions/`.

## Reference product

The UX target is Bigcapital (open source, NestJS + React). Its source is cached at `~/.opensrc/repos/github.com/bigcapitalhq/bigcapital/develop` (`opensrc path bigcapitalhq/bigcapital`). Useful places: `packages/webapp/src/containers/` (screens, drawers, forms), `packages/server/src/modules/` (rules), `packages/server/src/constants/accounts.ts` (account types).

**Bigcapital is AGPL-3.0. Read it for behaviour and flows only. Never copy its code, styles, strings, or assets into this repository.** Write everything from our own understanding, in our own structure.

## Domain terms

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| books | Pembukuan | The whole accounting dataset of the business. |
| base currency | Mata uang dasar | The currency every report is in. Chosen at setup, locked once anything is posted. |
| account | Akun | A line of the chart of accounts (`Daftar akun`). Has a type from a fixed list. |
| entry | Entri jurnal | One debit or credit line in `ledger_entries`. |
| source | Sumber | The document that produced entries (`source_type`, `source_id`): a manual journal, an invoice, a payment... |
| post | Posting | Writing a source's entries. Re-posting replaces all of them. |
| draft | Draf | A document saved without entries. |
| lock date | Tanggal kunci | No source dated on or before it may be created, changed, or deleted. |
| contact | Kontak | A customer (`Pelanggan`) or vendor (`Pemasok`). |
| item | Barang/Jasa | Something sold or bought: service, non-inventory, or inventory. |
| invoice | Faktur penjualan | Sale on credit, increases receivable. |
| sales receipt | Kuitansi penjualan | Sale paid at once. |
| estimate | Penawaran | Quote, no entries. |
| payment received | Pembayaran diterima | Money from a customer applied to invoices. |
| credit note | Nota kredit | Reduces what a customer owes. |
| bill | Tagihan pembelian | Purchase on credit, increases payable. |
| payment made | Pembayaran tagihan | Money to a vendor applied to bills. |
| vendor credit | Nota kredit pemasok | Reduces what we owe a vendor. |
| expense | Pengeluaran | Direct spending paid from cash or bank, no bill. |
| statement line | Mutasi bank | A pasted bank statement row waiting to be categorized or matched. |

## Rules specific to this project

- **Money is an integer in the currency's minor unit** (IDR has 0 decimals, USD 2). Never a float, never a decimal string, except exchange rates (TEXT decimal, see ADR 0001). Quantities are integers in thousandths.
- **Every amount on a source has two values**: in the source's currency and in the base currency. Reports read only the base values. A source in the base currency has `exchange_rate = '1'`.
- **Posting goes through the ledger plugin only** (`postEntries` / `unpostEntries` in `src/features/ledger/posting.ts`). No other file inserts into or deletes from `ledger_entries`. Posting refuses an unbalanced set (base debit total ≠ base credit total), a locked date, an inactive or header account.
- **A write that posts does everything in one `write(...)` method, with no `await`**: validate, save the document, post, update allocations, all inside `posting(storage, () => ...)` (`ledger/posting.ts`), so a refusal thrown by posting rolls back the document too. Either all of it happens or none.
- **Totals are computed on the server** from lines (`src/features/ledger/money.ts` helpers). The client's totals are a preview only.
- **Documents carry a `version`**; updates send it and get 409 when it changed (someone else edited).
- **The books are shared** by every signed-in account. There is no per-user ownership; `created_by`/`updated_by` are for history only. Missing ids answer 404.
- **Plugins of this project**: `ledger`, `contacts`, `items`, `sales`, `purchases`, `banking`, `reports`, `inventory`, `automation`, and `demo` (demo data only, nothing in the Worker). RPC methods are prefixed with the plugin name (`salesCreateInvoice`). Migrations start with the plugin name (`sales_0001_invoices`).
- **Paste import, not file upload.** Every import reads text pasted from Excel or Google Sheets (tab-separated) through the shared `PasteImport` component.
- **Demo data goes through the API.** `src/features/demo/seed.ts` builds a business's year day by day with the same requests the app sends (`bun run seed`, local or remote). When a request body or a rule changes, `demo/seed.test.ts` fails: update the seed with it, so the demo keeps working.
- Reusable UI (drawer, line editor, money input, report table, paste import, command palette) goes to `src/ui` on `main` first, then `bun run sync-main`.
- **Handoff:** at the end of every session, or when work stops mid-step, rewrite `docs/akuntansi/HANDOFF.md` (replace it, do not append) in the same commit as the work.
