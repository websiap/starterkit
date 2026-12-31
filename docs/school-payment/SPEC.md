# School payment on the starter: requirements and design

Status: approved by the user on 2026-12-04 (decisions in §11).

A school's tuition and student savings, for one school per deployment: payment types, student invoices, a cashier, student savings, scholarships, reports, and (last) a guardian portal with manual transfer. Adapted from the finance part of `ahwal-pb` (the user's own PocketBase project, `/home/fadlee/Projects/ahwal-pb`), whose code may be reused; the billing, receipt and counter approach comes from `usecase/bimbel`.

## 1. Scope

In: academic years, classes, students (minimal), payment types and tariffs, invoices (monthly and one-time), the cashier (one transaction pays many invoices), receipts, voiding, overpaid balances, student savings (deposit, withdrawal, paying invoices from savings), scholarships, reports (transactions, arrears, savings balances, daily cash), and a guardian portal with manual transfer verified by staff.

Out: branches/units (one school), payment gateways and virtual accounts, accounting journals, the rest of ahwal-pb (staff, forms, verification, academic records, Firebird sync, legacy ids).

### Where we deliberately differ from ahwal-pb

- **No legacy fields.** No `legacy_id`, `auto_increment`, Firebird outbox, or dual-write plan.
- **Savings get their own ledger** (`schoolpay_savings`), the design ahwal-pb wrote (`docs/specs/savings-table-separation.md`) but never built; ahwal-pb keeps savings in `transactions` with `category = 'savings'`.
- **Normalized invoice months.** ahwal-pb keeps monthly tariffs in `student_invoices.items` (JSON) and recomputes `paid_items` (JSON) in hooks; here each month is a row of `schoolpay_invoice_lines` and its `paid` is updated in the same `write(...)` as the payment.
- **Access in the Durable Object.** ahwal-pb uses coarse collection rules plus JSVM guards; here every RPC method resolves the actor (`actorOf`) and checks.
- **Overpayment is allowed to exist.** `usecase/bimbel` forbids `paid > amount` with a CHECK; here a tariff change or a scholarship may leave a line overpaid, and §6.4 resolves it.

## 2. Roles and access

| Role | Who | May |
|---|---|---|
| Admin (Bendahara) | core `admin` | everything: masters, tariffs, invoices, scholarships, every void, overpaid resolution, settings, staff accounts, reports |
| Cashier (Kasir) | core `member` with a `schoolpay_staff` row | record payments, savings deposits and withdrawals, print receipts, void own transactions of the same business day, see students, invoices and the daily cash report |
| Guardian (Wali) | core `member` linked to students through `schoolpay_guardians` (phase 7) | see the linked students' invoices, receipts and savings; submit a manual transfer with proof |

A member with neither row sees a "belum ditautkan" notice. A record outside the actor's reach answers 404; a cashier calling an admin route gets 403.

## 3. Data model

Money is an integer number of rupiah everywhere. Dates are `YYYY-MM-DD` in the school's timezone (setting). All tables start with `schoolpay_`.

- `academic_years`: `name` (`2026/2027`), `start_year`, `active` (exactly one active). A school year runs July to June; months are stored as 1–12 and listed in school order (7…12, 1…6).
- `classes`: `year_id`, `name`, `grade` (1–12), unique (`year_id`, `name`).
- `students`: `nis` (unique), `name`, `gender`, `guardian_name`, `guardian_phone`, `status` (`aktif`, `lulus`, `keluar`), `archived_at`.
- `enrollments`: (`student_id`, `year_id`) unique, `class_id`. A student's class for a year.
- `staff`: `user_id` → cashier.
- `methods`: payment methods (`Tunai`, `Transfer BSI`, ...), `kind` (`cash`, `transfer`, `savings`), `active`, `sort`. Two system rows are seeded and cannot be removed: `Tabungan` (`kind = 'savings'`, a payment funded from savings) and `Pemindahan` (`kind = 'offset'`, a cart whose signed total is 0, §6.4). `Tunai` is seeded too.
- `payment_types`: `year_id`, `name`, `kind` (`monthly`, `once`), `amount` (default; a monthly type's amount is per month), `sort`, `active`, `copied_from`.
- `type_grade_tariffs`: (`type_id`, `grade`) unique, `amount`: a grade's tariff instead of the default.
- `invoices`: (`student_id`, `type_id`) unique, `note`, `cancelled_at`, `cancel_reason`.
- `invoice_lines`: (`invoice_id`, `month`) unique; `month` NULL for a one-time type, 1–12 for monthly; `base_tariff` (what the type gave), `tariff` (what is owed now, after scholarship or a manual change), `paid` (signed sum of posted payment lines). `remaining = tariff − paid`; negative means overpaid.
- `transactions`: `number` (unique), `token` (public receipt link), `student_id`, `date`, `method_id`, `total` (signed), `note`, `recorded_by`, `request_id` (phase 7), `voided_at`, `voided_by`, `void_reason`.
- `transaction_lines`: `transaction_id`, `line_id` (an invoice line), `amount` (signed, non-zero).
- `savings`: `number` (unique), `student_id`, `date`, `type` (`deposit`, `withdrawal`), `amount` (> 0), `method_id`, `transaction_id` (set when the entry funds or receives a tuition transaction), `note`, `recorded_by`, `voided_at`, `voided_by`, `void_reason`. Balance = sum of deposits − withdrawals not voided.
- `counters`: (`scope`, `format`, `period`) primary key, `last`. Scopes `payment` and `savings` (§6.6).
- `scholarship_categories`, `scholarships`: §7.
- `guardians`, `payment_requests`, `payment_request_lines`: §9.
- `audit`: who did what (as in `usecase/bimbel`): voids, tariff changes, overpaid resolutions, scholarship changes, withdrawals.

## 4. Students and classes

- Academic years and classes: admin creates them; one year is active and is the default everywhere.
- Students: data table with search (name, NIS) and filters (class, status); create, edit, status, archive. Paste import (starter `PasteImport`) of NIS, name, class, guardian name and phone.
- Year-end: the admin moves picked students to a class of the next year (enrollment rows), as `usecase/bimbel` does for promotion.

## 5. Payment types and invoices

### 5.1 Payment types

Per academic year: name, monthly or one-time, default amount, optional per-grade amounts. "Salin dari tahun lalu" copies the types of the previous year (ahwal-pb `useCopyPaymentTypes`).

### 5.2 Generating invoices

The admin picks a type and the students (by class, grade, or by hand), previews tariff groups (grade tariff, else default; or one amount for all), then generates. Generation is idempotent: a student who has an invoice for the type is skipped. A monthly type creates 12 lines; a one-time type one line. Port `planInvoiceTariffs` (ahwal-pb `frontend/src/features/payments/lib/invoiceTariffs.ts`) without the branch part.

### 5.3 Changing a tariff

- One invoice: the admin edits a line's tariff (or all months of one invoice).
- Many: the admin changes a type's tariff for picked invoices and months; the preview lists the invoices that will become **overpaid** and by how much before anything is written (ahwal-pb `bulkUpdateInvoiceTariff`, `invoiceBulkPlan`).
- A tariff never goes below 0. Lowering it below `paid` is allowed and makes the line overpaid (§6.4). Each change is audited with old and new values.
- Cancelling an invoice is allowed only when nothing is paid on it (else void the payments or resolve the balance first).

### 5.4 Line state

| State | Rule |
|---|---|
| Belum bayar | `paid = 0`, `tariff > 0` |
| Sebagian | `0 < paid < tariff` |
| Lunas | `paid = tariff` (a line with tariff 0 and nothing paid is lunas) |
| Lebih bayar | `paid > tariff` |

Port `invoicePaymentSummary` and `invoiceStatePresentation` from ahwal-pb.

## 6. Cashier

### 6.1 Recording a payment

The cashier picks a student (search by name or NIS) and sees the open lines of the active year, plus older years with something left. They add lines to a cart (a monthly line per month), the amount defaults to the remaining and may be lowered (≥ 1), choose a method and date (today by default; admin may backdate), and save.

Below the open lines, a folded section shows the settled lines (paid in full or overpaid) of the student's invoices that are not cancelled; each opens the payments that paid it, to find or reprint a receipt.

Rules, checked on the server inside one `write(...)` against the current rows:

- every line belongs to the student and its invoice is not cancelled;
- a line appears at most once;
- `1 ≤ amount ≤ remaining` for a positive line (no overpayment at the cashier);
- the total is a safe integer.

The write creates the transaction (number from the payment counter, §6.6), its lines, and updates each `invoice_lines.paid`. Port the checks from ahwal-pb `lib/payments/signedPaymentTransaction.ts` (`validateItems`).

### 6.2 Paying from savings

Method `Tabungan`: the same write also creates a savings withdrawal of the total, linked to the transaction, and refuses when the balance is below the total. One click, no second entry (ahwal-pb `savingsSettlement`). A cart may not mix savings and cash in one transaction; the cashier makes two.

### 6.3 Receipt

A printable A5 receipt per transaction: school name, number, date, student, class, lines (type, month, amount, remaining after), total, method, cashier. Public link `/k/:token` for sending by WhatsApp (`wa.me` link to the guardian's phone), as in `usecase/bimbel`. Reprints show "Cetak ulang".

### 6.4 Overpaid balances

Why they happen: a tariff is lowered after it was paid (the common case at the user's schools), or a scholarship is granted for months already paid.

An overpaid line shows "Lebih bayar Rp X" and can enter the cashier's cart as a **negative** line, from −X to −1 (ahwal-pb's signed cart, `docs/superpowers/specs/2026-07-25-overpaid-payment-cart-design.md`). The cart's signed total decides what happens:

| Net total | Meaning | Result |
|---|---|---|
| > 0 | the credit pays part of other lines | the guardian pays the rest with the chosen method |
| = 0 | move the credit to other lines | no money moves; method is recorded as `Pemindahan` |
| < 0 | money goes back | either a cash refund (method cash/transfer) or a **deposit to savings** (one write: transaction + linked savings deposit) |

Only the admin may put a negative line in a cart (§11). The receipt shows credit lines as "Pemindahan lebih bayar".

### 6.5 Voiding

A transaction is voided with a reason: `paid` of each line goes back, a linked savings entry is voided too, the number is kept, the receipt shows "DIBATALKAN". A cashier may void their own transactions of the same business day; the admin any. Voiding a transaction that would leave a savings balance negative (a deposit already spent) is refused with the reason.

### 6.6 Numbers

Two settings hold the formats, one for payments and one for savings. Defaults `TRX/{YYYY}/{MM}/{NNNNNN}` and `TAB/{YYYY}/{MM}/{NNNNNN}`. Tokens: `{YYYY}`, `{YY}`, `{MM}` (of the transaction date) and one run of 3 to 8 `N` (the sequence, zero-padded); other characters are letters, digits, `/`, `-`, `.`. The format decides when the sequence restarts: monthly when it has `{MM}`, yearly when it has a year but no month, never otherwise. The counter is keyed by scope, format and period, so changing the format starts a new sequence and going back to an old format continues it; a number that already exists is skipped. The settings form shows an example number.

## 7. Scholarships

Ported from ahwal-pb (`scholarships`, `scholarshipRulesPure`, `scholarshipsPure`).

- `scholarship_categories`: name, active, sort.
- `scholarships`: `student_id`, `type_id` (monthly or one-time), `category_id`, `start_month`, `end_month` (school order; both NULL on a one-time type, where the scholarship covers the single line, as for uang gedung or daftar ulang), `reduced_tariff`, `basis`, `note`. No two scholarships of one student and type overlap in months; a one-time type takes one per student. A type's kind cannot change once a scholarship uses it.
- Creating, changing or removing one sets `tariff` of the lines in range to `reduced_tariff` (or back to `base_tariff`) in the same write. Months already paid above the new tariff become overpaid and follow §6.4. The preview says so before saving.
- Recap per year and category (count, total reduction); paste import of a list.

## 8. Savings

- Deposit and withdrawal by the cashier: student, amount, method, note. Number from the savings counter (§6.6).
- A withdrawal may not exceed the balance (no exceptions; §11).
- Student savings page: balance, history with running balance (computed when read, newest or oldest first), print of a passbook-style statement for a period.
- Corrections are voids with a reason, never edits or deletes. Cashier: own entries of the same business day; admin: any, if the balance stays ≥ 0.
- Reports: balances per class, deposits and withdrawals per period.

## 9. Guardian portal (last phase)

- Accounts: the admin links a member account to one or more students (`guardians`). Login by phone number (starter `login`/`username` with `normalize` in `src/project/config.ts`); the admin creates the account and a first password.
- The guardian sees each linked student's invoices (state per month), receipts, and savings balance and history.
- Manual transfer: the guardian picks open lines (full remaining amounts), sees the school's bank accounts (setting), uploads a proof image (starter `upload`; approach from `usecase/donations` `bukti`), and submits. Request states: `menunggu`, `disetujui`, `ditolak`, `dibatalkan`.
- Staff verification: a queue of pending requests; approving re-checks every line against the current rows and records a normal transaction (method = the chosen transfer method, `request_id` set) in one write; a line that is no longer open makes the approval fail with a clear message. Rejecting needs a reason. The guardian can cancel a pending request.
- Paying from savings in the portal is not in v1 (§11).

## 10. Reports and dashboard

- Transactions: period, method, cashier, student, void state; totals; export (starter `CopyTsv`/CSV).
- Daily cash (Setoran kasir): per cashier and method for a day, for handing cash over.
- Arrears (Tunggakan): per class and per student, up to a month of the year; print and export (port `tunggakanPure`).
- Savings balances per class.
- Dashboard: today's income, this month's income, arrears total, savings total, pending transfer requests.

## 11. Decisions (user, 2026-12-04)

- Guardian portal: yes, in one of the last phases.
- Online payment: manual transfer with proof, verified by staff. No gateway, no virtual account.
- No branches: one school per deployment.
- Scholarships: yes, before the guardian portal.
- Cashier role: yes, besides the admin.
- Overpaid balances matter: they come mostly from tariff changes after payment; §6.4 handles them.
- Only the admin resolves overpaid balances; a withdrawal never exceeds the balance; no paying from savings in the portal in v1 (drafts accepted).
- Transaction numbers are configurable (§6.6).
- Receipts are A5.
- Students come in by pasting from a spreadsheet; no other import.
- Onboarding, sample data and reset (2026-12-05, after a three-round grilling): §13.
- Sample data has one size, the small one (2026-12-06): the five-year seed exceeds the free daily write quota. §13.2.

## 12. Open questions

None.

## 13. Onboarding, sample data, reset (2026-12-05)

A new school must reach a working app without training, and must be able to try the app on fictional data first
without fear. Decided with the user in three rounds (private artifact https://claude.ai/artifact/H1PVkf5houb2rqASbCT36y).

### 13.1 Wizard

- Shown to the bendahara, full screen (no sidebar), while onboarding is not done. A new database is not done; a database
  that already had an academic year when this shipped is marked done by the migration. A kasir sees "Sekolah belum
  disiapkan" while there is no academic year; a guardian keeps "Akun belum ditautkan".
- First screen (only while there is no academic year): **Data asli** or **Data contoh** (§13.2).
- Real path, saved per step through the existing API: school profile (name, address; settings) → academic year (first one
  active) → classes → payment types and tariffs → students (paste import) → invoices. Profile and year are required; the
  other steps can be skipped, and the wizard can be left ("Keluar dari wizard") once the year exists. Where the wizard
  stands is read from the data, not stored.
- Leaving or finishing marks onboarding done. Beranda then shows the remaining-steps card: skipped steps, the first
  payment, a transfer method, a cashier account. It has "Lanjutkan wizard" (opens the wizard at the first open step) and
  "Sembunyikan". It goes away when it is hidden, or once a first payment, a transfer method and a cashier account
  exist (the year's own steps come before a first payment; a student invoiced late after that is Beranda's ordinary
  "belum ditagih" task). A database that had a transaction when this
  shipped starts hidden.

### 13.2 Sample data

- Offered on the wizard's first screen, also in production. One size: two years, grades 7 and 8, about 110 students,
  about a minute (slower on a cold or busy server). It writes about 25,000 rows and a reset about as many again, so the
  screen notes that making and resetting sample data uses about half of Cloudflare's free daily write quota (100,000
  rows). The five-year seed of `bun run seed` writes about 170,000 rows, more than the free quota in one go, so it stays
  a local tool (decided 2026-12-06, after a test deploy ran out of quota). The bendahara
  retypes their password (checked with the starter's `confirmAdmin`, sharing the per-session limit of §13.3); the demo
  cashier `kasir1` and the demo guardian `0812 0000 0001` get that password and must
  change it at their first sign-in.
- The seed runs in the bendahara's browser through the app's own API (the same `seedDemo` as `bun run seed`), with a
  progress bar; the tab must stay open. It does not change the school profile. Its payments and savings entries go in
  batches of up to 250 (`POST /api/schoolpay/onboarding/demo-batch`, bendahara only, each through the same rules as its
  own route) rather than one request each: the time was network round trips, not work (2026-12-07).
- While the data is sample data: a "Data contoh" badge in the top bar of every page, a banner on Beranda and the guardian
  portal, and a CONTOH stamp on receipts (also `/k/:token`), savings slips and printed reports. Sample data never becomes
  real data: the marks stay until a reset.
- A seed that stopped (tab closed) leaves the state `running`: the banner reads "Data contoh belum lengkap" with Reset
  and Ulangi (reset, then seed again).

### 13.3 Reset

- The one exception to "financial records are never edited or deleted". Bendahara only, and only while the data is sample
  data or the school has no transaction yet: no cashier payment (voided ones count), no savings entry, no guardian
  transfer request.
- Guards: the bendahara retypes their password (checked with the starter's `confirmAdmin`: 5 wrong tries block that
  session for up to 15 minutes with `429`, shared with sample data and admin confirmation; a right password clears the
  count and never locks the account out; a bendahara without a password gets `403` explaining how to set one) and types
  `RESET`.
- Deletes, in one write: every academic year, class, student, payment type, invoice, transaction, savings entry,
  scholarship and category, transfer request (and its proof file in R2, after the write), counter, payment method other
  than the three built-in ones (re-created), the audit log, guardian accounts, and with sample data the cashier accounts
  the seed made. Keeps the bendahara accounts, cashier accounts made before, the school profile and every setting.
  Writes one audit entry `data.reset`. Onboarding starts again.
- Offered in the sample-data banner and badge, and at the bottom of Data sekolah while it is allowed.

### 13.4 State

`schoolpay_state` (key, value): `onboarding` = `done`; `demo` = `running` | `ready` with `demo_started_at`;
`setup_hidden` = `1`. `Me` carries `onboarding` (bendahara, not done), `demo` and `ready` (an academic year exists).
API under `/api/schoolpay/onboarding`: `GET` (state, steps, `resettable`), `POST finish`, `POST hide`, `POST demo`
(`{ password }`), `POST demo-done`, `POST reset` (`{ password, confirm }`).
