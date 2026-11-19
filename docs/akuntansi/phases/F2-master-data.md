# F2 Master data

Goal: customers, vendors, items, and tax rates exist, can be imported by pasting, and have opening balances, so sales and purchases (F3, F4) only add documents.

Status: done. Needs F1.

## Data

`contacts` plugin, `contacts_0001_contacts`:
- `contacts(id, kind 'customer'|'vendor', display_name, company_name, person_name, email, phone, whatsapp, npwp, billing_address, shipping_address, payment_terms_days, currency_code NULL, credit_limit NULL, notes, active, created_at, updated_at, version)`. A business that is both customer and vendor is two contacts (Bigcapital does the same); a link field `pair_id` lets the drawer show both.
- Opening balance per contact: rows on the opening journal with the receivable or payable account and the contact (R-LEDGER-3), entered on the contact form or the opening balance screen.

`items` plugin, `items_0001_items`:
- `item_categories(id, name UNIQUE, active)`, `units(id, name UNIQUE)` seeded with pcs, unit, jam, hari, bulan, kg, liter, meter, paket.
- `items(id, kind 'service'|'non_inventory'|'inventory', code UNIQUE NULL, name, category_id, unit_id, sellable, purchasable, sell_price, sell_account_id, sell_tax_id, sell_description, cost_price, cost_account_id, purchase_tax_id, purchase_description, inventory_account_id, cogs_account_id, reorder_point, active, created_at, updated_at, version)`. `inventory` is accepted only from F7; the column and checks exist now.
- `tax_rates(id, name, code, rate (hundredths of %), kind 'output'|'input'|'both', output_account_id, input_account_id, active, is_default)`. Seed: "PPN 11%" and "PPN 12%" (kind both, `vat_out`/`vat_in`), "Bebas PPN" (0%).

Documents (F3, F4) store `prices_include_tax` per document: when true, line amounts include tax and the tax is extracted per rate (`tax = round(amount × rate / (10000 + rate))`).

## Rules

- Contact display name required, unique per kind; email and phone formats checked; deactivate instead of delete when used by any document.
- Item: name required; a sellable item needs a sell account of an income type; a purchasable one needs a cost account of an expense, COGS, or asset type; kind cannot change once the item is used (except service ↔ non-inventory).
- Tax rate: rate 0 to 100%, accounts of the right root type; used rates can be deactivated, not deleted.

## RPC

`contactsList`, `contactsGet` (with receivable or payable balance, overdue, last activity), `contactsSave`, `contactsDelete`, `contactsPreviewImport`, `contactsCommitImport`, `contactsSearch`; `itemsList`, `itemsGet`, `itemsSave`, `itemsDelete`, `itemsPreviewImport`, `itemsCommitImport`, `itemsSearch`, `itemsCategories*`, `itemsUnits*`, `itemsTaxRates*`.

## Screens

- **Penjualan → Pelanggan**, **Pembelian → Pemasok**: list (name, phone, balance, overdue), drawer (profile, balance, tabs: Transaksi, Jurnal; actions: new invoice/bill for this contact once F3/F4 exist, WhatsApp, edit), form sheet with sections (Profil, Alamat, Pajak, Pembayaran, Saldo awal). Quick-create sheet (name, phone) for pickers.
- **Barang → Barang & jasa**: list with kind, code, price, cost, category; drawer with prices, accounts, and (from F3) sales/purchases history; form page with Penjualan and Pembelian sections (enabled by checkboxes). Quick-create sheet for pickers. **Kategori** and **Satuan** pages (simple lists).
- **Pengaturan → Pajak**: tax rates list and form; default rate for new documents.
- Paste import for contacts (`nama, perusahaan, email, telepon, NPWP, alamat, termin, saldo awal`) and items (`kode, nama, jenis, kategori, satuan, harga jual, akun penjualan, harga beli, akun pembelian, pajak`).
- Opening balance screen (F1) gains receivable and payable rows per contact.

## Steps

- [x] S1 contacts migration, RPC, tests (validation, deactivate when used, balances from entries).
- [x] S2 contacts UI (list, drawer, form, quick-create) and paste import.
- [x] S3 items, categories, units migration, RPC, tests; UI and paste import.
- [x] S4 tax rates, seed, settings page; `money.ts` inclusive/exclusive tax functions with tests.
- [x] S5 contact opening balances (form and opening balance screen), tests that the receivable and payable accounts equal the sum of contacts' balances.
- [x] S6 command palette search for contacts and items; shortcuts `shift+C` (customer), `shift+V` (vendor), `shift+T` (item; `shift+I` is kept for invoices in F3).
- [x] Manual pass in the browser, desktop and 360 px.

## Acceptance criteria

- AC-F2-01 Receivable and payable account balances always equal the sum of their contacts' balances.
- AC-F2-02 A contact or item used by a posted document cannot be deleted; deactivated ones are hidden from pickers but stay on old documents.
- AC-F2-03 Inclusive tax: 111,000 at 11% splits into 100,000 + 11,000; per-rate rounding is tested with three lines that would round differently line by line.
- AC-F2-04 Importing 1,000 contacts with one invalid email commits nothing and shows the row.

## Log

- 2026-11-19: S6 and manual pass (ego-browser, throwaway database): `shift+C`, `shift+V`, `shift+T` open the new customer, vendor, and item forms from the home page; a customer typed with a bad email shows the field error, then saved with an opening balance typed digit by digit (live grouping gives `1.500.000`); items imported through the real paste dialog (bad rows named: inventory kind, unknown unit; skipped; the rest saved with the category created); vendors imported with opening balances (bad email named); opening balance screen shows and saves contacts; no horizontal overflow at 360 px on customers, vendors, items, categories, units, taxes, opening balances, and the new-contact, new-item, and contact drawer views. One fix from the pass: the contact row's remove button sits in the name row on small screens. F2 done; 439 tests.

- 2026-11-19: S5: R-LEDGER-3 in `postEntries` (receivable lines need a customer, payable lines a vendor, any contact must exist; field `entries.N.contactId`). Opening lines carry `contactId` (duplicate = same account and contact); `GET /api/ledger/opening-balances` also returns the `contacts` they name. Contact form gets "Saldo awal" (`openingBalance`: debit on the system receivable for a customer, credit on payable for a vendor; send nothing to leave it, 0 to clear), saved with the contact in one `posting(...)`, so a refusal (locked start of the books) undoes the contact; import gets a "Saldo awal" column (one opening journal update for all rows, all or nothing). `Contact.opening_balance` added. RPC `contactsCreate`, `contactsUpdate`, `contactsCommitImport` now take `userId` first. Opening balance screen: sections "Piutang usaha per pelanggan" and "Hutang usaha per pemasok" with an add-contact picker (type to search), debit and credit per contact. Manual journals still cannot use receivable or payable accounts (picker hides them; the server refuses a line without contact). AC-F2-01 tested across opening balances, entries, and import. 7 tests (439 total). Checked in the browser.

- 2026-11-19: S4: `money.ts` `taxExcluded`, `taxIncluded`, `taxGroups` (rounded once per rate, BigInt, half away from zero; AC-F2-03 with 111,000 at 11% and three lines that differ line by line). Tax rates: `GET /api/tax-rates` (every account; now with `used` and account names), admin-only writes `POST /api/admin/tax-rates`, `PUT|DELETE /api/admin/tax-rates/:id`, `POST …/:id/active`; RPC `itemsCreateTaxRate|UpdateTaxRate|SetTaxRateActive|DeleteTaxRate`. Rules: unique name and code, rate 0 to 100%, output account a liability and input account an asset (null = system PPN account), the account of the side a kind does not serve is dropped, one default which must be active and is lost on deactivation, a rate items use cannot be deleted nor narrowed away from the side they use. No `version` column: last save wins (admin-only settings). Page `/admin/taxes` ("Pajak" under Pengelolaan, not a Pengaturan sub-page). 6 tests plus 5 money tests (432 total). Checked in the browser.

- 2026-11-19: S3: `items` plugin (`items_0001_items`: `item_categories`, `units` seeded, `tax_rates` seeded with PPN 11%, PPN 12%, Bebas PPN and null accounts meaning the system PPN accounts, `items`; unique names and codes ignoring case). RPC `items*` (create and update are two methods; categories and units each list, create, update, delete), API `/api/items` (+ `[id]`, `[id]/active`, `search?purpose=sell|buy`, `import/preview|commit`), `/api/item-categories`, `/api/units`, `GET /api/tax-rates`. Rules: inventory kind refused until F7; sellable needs an income account, purchasable an expense, COGS, or asset one (never receivable or payable, headers, inactive); tax kind must suit the side; a used item switches only between service and non-inventory; cleared fields for the side not used. Pages `/app/items` (list, drawer, `ItemSheet` as a sheet, not a page, `QuickItemSheet` for pickers), `/app/items/categories`, `/app/items/units` (`NamedList`), sidebar group Barang, palette "Barang atau jasa baru" and item search. Import columns kode, nama, jenis, kategori (created if new), satuan (must exist), harga jual, akun penjualan, harga beli, akun pembelian, pajak; accounts default to the first income account and to cost of goods sold. S4 still owns tax rate rules, screen, and `money.ts` tax functions. 14 tests (421 total). Checked in the browser at desktop and 360 px.

- 2026-11-19: S2: `/app/customers` and `/app/vendors` (`ContactList`: DataTable on `/api/customers|vendors`, drawer with Detail and Jurnal tabs, WhatsApp link, pair link), `ContactSheet` (Profil, Alamat, Pajak, Pembayaran; "Juga pemasok/pelanggan" pair picker), `QuickContactSheet` (name and phone, for pickers in F3/F4), paste import (`/api/contacts/import/preview|commit`, `ContactImport`; columns nama, perusahaan, email, telepon, NPWP, alamat, termin; saldo awal joins in S5), `GET /api/contacts/:id/entries`. Sidebar groups Penjualan and Pemasok, palette "Pelanggan baru", "Pemasok baru" and contact search already in (S6 adds the shortcuts). AC-F2-04 tested with 1,000 rows. `main`: `NumberInput` now groups thousands while typing (`groupAsTyped`), asked by the user. 407 tests. Checked in the browser at desktop and 360 px.

- 2026-11-19: S1: `contacts` plugin (`contacts_0001_contacts`, unique name per kind and `pair_id` both ways); RPC `contactsList|Get|Create|Update|SetActive|Delete|Search` (create and update are two methods, not one `contactsSave`); API `/api/contacts`, `[id]`, `[id]/active`, `search`. Balance = receivable (customer) or payable (vendor) entries carrying the contact; `used` counts entries and journal lines (F3/F4 add their tables to `USED` in `server.ts`). Not yet: `overdue` (needs due dates from F3), import (S2). 8 tests (399 total).
