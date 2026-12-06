# Project notes: school-payment

A school's tuition invoices, cashier, student savings, scholarships and (last) a guardian portal with manual transfer. One school per deployment, no branches. Adapted from the finance part of the user's PocketBase project `ahwal-pb` (`/home/fadlee/Projects/ahwal-pb`); its code may be reused.

Read in this order: [docs/school-payment/HANDOFF.md](docs/school-payment/HANDOFF.md), this file, [docs/school-payment/SPEC.md](docs/school-payment/SPEC.md), [docs/school-payment/PLAN.md](docs/school-payment/PLAN.md).

## Domain terms

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| academic year | Tahun ajaran | July to June; months listed 7…12, 1…6. One is active. |
| payment type | Jenis pembayaran | Per academic year; `monthly` (SPP) or `once`. |
| invoice / line | Tagihan / bulan | One invoice per student and type; one line per month, or one line for a one-time type. |
| transaction | Transaksi / kuitansi | One cashier payment over many lines; number `TRX/...`. |
| overpaid | Lebih bayar | `paid > tariff` on a line, mostly after a tariff change or a scholarship. |
| savings | Tabungan | Per-student ledger of deposits and withdrawals; number `TAB/...`. |
| scholarship | Beasiswa | Reduced tariff for one type: a month range of a monthly type, or the single line of a one-time type (no months). |
| cashier | Kasir | Core `member` with a `schoolpay_staff` row. |
| treasurer | Bendahara | Core `admin`. |
| guardian | Wali | Core `member` linked to students (portal phase). |

## Rules specific to this project

- One plugin, `src/features/schoolpay/`. RPC methods start with `schoolpay`, migrations and tables with `schoolpay_`.
- Money is an integer number of rupiah. No floats.
- Access is resolved in the Durable Object from the user id on every call (`actorOf`).
- A payment, its lines, the invoice lines' `paid`, and any linked savings entry are written in one `write(...)`.
- Financial records are never edited or deleted: corrections are voids with a reason. The one exception is the reset of SPEC §13.3 (sample data, or a school with no transaction yet).
- Handoff: rewrite `docs/school-payment/HANDOFF.md` at the end of every session, in the same commit as the work.
