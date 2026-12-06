# School payment implementation plan

Status: approved (SPEC §11, 2026-12-04). Phases run in order, committed in steps.

## Execution rules

- Work on `usecase/school-payment` in the worktree `../websiap-starterkit-school-payment`. Project code lives in `src/features/schoolpay/` and `src/project/`; never edit a file that comes from `main` except the shared files listed in AGENTS.md.
- One plugin, `schoolpay`: RPC methods start with `schoolpay`, migrations with `schoolpay_`, tables with `schoolpay_`. Routes thin; SQL and rules in one server file per domain (`students.ts`, `types.ts`, `invoices.ts`, `cashier.ts`, `savings.ts`, `scholarships.ts`, `reports.ts`, `portal.ts`, `audit.ts`), called from `plugin.ts`.
- Access resolved in the Durable Object on every call (`actorOf`). Every write method in `write(...)`; no `await` between a check and its write.
- Reuse first: `usecase/bimbel` (billing, receipts, counters, audit, WhatsApp links, promotion, seed), ahwal-pb pure modules (port with their tests), starter `src/ui/` pieces.
- Per slice: `bun run check`, `bun run test`, and a browser check at desktop and 360 px with `admin` / `Password123!@#`.
- Rewrite `docs/school-payment/HANDOFF.md` at the end of every session, in the same commit as the work.

## Phases

### 0. Project setup
- [x] Worktree and branch; `bun run init-project school-payment` (class alias `SchoolPaymentDb`).
- [x] `src/project/config.ts`: `appName` "Pembayaran Sekolah", `areas: 'combined'`, `disabled: ['home', 'notes']`, `roleLabels` (`admin` → "Bendahara", `member` → "Staf").
- [x] Plugin skeleton `src/features/schoolpay/`: `plugin.ts`, `settings.ts` (school name, address, receipt footer, timezone, number formats), `numbers.ts`, `contract.ts`, `client.ts`, `access.ts`, `http.ts`, migration `schoolpay_0001_core` with every table of SPEC §3 except the portal's; `/`, `/app`, `/admin` served by the plugin. (The bank accounts setting comes with the portal, phase 8.)
- Seed script moved to the end of phase 2: like bimbel's, it drives the HTTP API, which does not exist yet.

Exit: admin sees an empty dashboard; an unlinked member sees "belum ditautkan"; `init-project --check` passes.

### 1. Masters and students
- [x] Academic years, classes, payment methods (savings method seeded), cashier accounts: one page, Data sekolah (`/app/data-sekolah`).
- [x] Students table, form, status, archive, paste import; enrollments; year-end move (`/app/siswa`).
- [x] Audit writer and page (`/app/audit`).

### 2. Payment types and invoices
- [x] Seed script (`bun run seed -- --url <worker>`, as bimbel's): a year, classes, about sixty students, payment types, invoices; refuses a non-empty database. Later phases add payments, savings and scholarships to it.
- [x] Types per year with grade tariffs; copy from the previous year (`/app/jenis-pembayaran`).
- [x] Invoice generation with preview (`planInvoiceTariffs` rewritten for grades; scholarships applied at generation).
- [x] Student invoice page (`/app/siswa/:id`, lines in school order, states of SPEC §5.4).
- [x] Tariff changes, single and bulk, with the overpaid preview; invoice cancel.

### 3. Cashier and receipts
- [x] Cashier page: student picker, cart, method, total; `schoolpayPay` (port `validateItems`).
- [x] Counter, receipt page (print layouts), public `/k/:token`, WhatsApp link.
- [x] Void with the cashier/admin rule.

### 4. Savings
- [x] Deposit, withdrawal, balance, history with running balance, statement print.
- [x] Pay from savings in the cashier (one write).
- [x] Void rules (balance stays ≥ 0).

### 5. Overpaid balances
- [x] Negative lines in the cart (admin), net > 0 / = 0 / < 0, refund or deposit to savings.
- [x] Receipt wording for credit lines; tests for each case, including a tariff lowered after payment.

### 6. Scholarships
- [x] Categories; scholarships with month ranges and overlap check; lines retariffed in the same write; overpaid preview.
- [x] Recap and paste import.
- [x] One-time types too (uang gedung, daftar ulang): no months, covers the single line, one per student and type (2026-12-07).

### 7. Reports and dashboard
- [x] Transactions, daily cash, arrears (port `tunggakanPure`), savings balances; export.
- [x] Dashboard cards.

### 8. Guardian portal
- [x] Guardian links and phone login; portal pages (invoices, receipts, savings).
- [x] Manual transfer request with proof upload; staff queue, approve (re-check, one write), reject, cancel.

### 9. Onboarding, sample data, reset (SPEC §13)
- [x] State migration, `onboarding.ts` (state, finish, hide, demo start/finish, reset), routes, `Me` fields, seed sizes.
- [x] Wizard (`app/Onboarding.tsx`), remaining-steps card, kasir notice.
- [x] Sample-data marks (badge, banners, CONTOH stamp), reset dialog, Data sekolah section.
- [x] Tests (`onboarding.test.ts`), browser check at 1280 and 360 px.

## Log

- 2026-12-04: analysed ahwal-pb's finance part; branch and worktree created; SPEC and PLAN drafted; decisions recorded (SPEC §11).
- 2026-12-04: interactive prototype published as a private artifact (https://claude.ai/artifact/V5hyzGdmtD2pkMiYABLEQ3), the visual reference.
- 2026-12-04: phase 0 done: config, plugin skeleton, migration, settings, role check, tests (`schoolpay.test.ts`, `numbers.test.ts`); check and test green; browser check at 1280 and 360 px.
- 2026-12-04: phase 1 step 1 and 3 done: `masters.ts` (years, classes, methods), `staff.ts` (cashier accounts: new account or an existing member), `audit.ts`; pages Data sekolah and Log audit; `masters.test.ts`; check and test green; browser check at 1280 and 360 px.
- 2026-12-04: phase 1 done: `students.ts` (list per year with class/status/archive filters, form, status, archive, paste import into the active year's classes, year-end move or graduation per class), page Siswa; `students.test.ts`; check and test green; browser check at 1280 and 360 px.
- 2026-12-04: phase 2 done: `types.ts`, `invoices.ts` (generation, student invoices, type invoices, single and bulk tariff changes with overpaid preview, cancel), `seed.ts` + `scripts/seed.ts`, `time.ts`; `/api/schoolpay/me` gives `today`; pages Jenis pembayaran and the student page; tests `invoices.test.ts`, `seed.test.ts`. ahwal-pb's pure modules are shaped for JSON months, so the logic was rewritten for normalized lines rather than ported.
- 2026-12-04: phases 3, 4 and 5 done: `cashier.ts` (checks of SPEC 6.1/6.2/6.4 in one write, signed cart, pay from savings, receipts, voids, transaction list), `counter.ts`, `savings.ts` (ledger with running balance, deposits, withdrawals, voids, slips), `words.ts` and `wa.ts` (from bimbel), migration `schoolpay_0002_printed`; pages Kasir, Transaksi, Tabungan, the receipt (`/app/kuitansi/:id`, A5 print, reprint mark, WhatsApp) and public `/k/:token`; the student page shows payments and links to the cashier and savings; the seed adds payments and savings; `cashier.test.ts`. Check and test green; browser check at 1280 and 360 px, print views checked.
- 2026-12-04: phase 6 done: `scholarships.ts` (categories; scholarships per student and monthly type with a month range in school order, no overlap; create, change and remove retariff only the months they leave or enter, in the same write; preview with the overpaid it makes; recap per category; paste import, all rows or none), page Beasiswa (`/app/beasiswa`); the seed adds six scholarships; `scholarships.test.ts`. Check and test green; browser check at 1280 and 360 px.
- 2026-12-04: phase 7 done: `reports.ts` (daily cash per cashier and method, payments and counter savings, without voids and money-less methods; arrears per class and student up to a month with one-time lines, as month runs `SPP: Okt–Des`; savings balances per class; dashboard), page Laporan (`/app/laporan`, tabs Setoran kasir, Tunggakan, Tabungan, each with copy to spreadsheet and A4 print) and Beranda cards; `reports.test.ts`. ahwal-pb's `tunggakanPure` (aging, due days, letters) was not ported: SPEC asks for arrears up to a month only. Check and test green; browser check at 1280 and 360 px.
- 2026-12-04: phase 8 done, PLAN complete: migration `schoolpay_0003_portal` (guardians, payment requests and their lines, `request_id` on transactions), role `wali`, sign-in by phone number (`username.normalize` = `loginName` in `contract.ts`), setting `schoolpay.bankAccounts`, R2 bucket `PRIVATE_FILES` for proofs (`files.ts` from usecase/donations); `portal.ts` (links, the guardian's view, requests: create with proof, approve through `cashier.record` in one write, reject, cancel; proof route), pages Beranda (portal), `/app/anak/:id`, `/app/transfer`, `/app/transfer/:id`, `/app/verifikasi`, and the guardian accounts on the student page; the seed links a guardian; `portal.test.ts`. Check and test green; browser check of the whole flow (link, phone sign-in with the forced password change, transfer with a proof, approve) at 1280 and 360 px.
- 2026-12-05: phase 9 specified (SPEC §13) after a three-round grilling on onboarding.
- 2026-12-05: phase 9 done: migration `schoolpay_0004_onboarding` (`schoolpay_state`, backfill for live schools), `onboarding.ts` (facts, finish, hide, demo start/finish, reset in one transaction with password and RESET), routes under `/api/schoolpay/onboarding`, `Me.demo/onboarding/ready`, `ReceiptSchool.demo`; seed sizes `kecil`/`besar` with `profile: false` and progress; `app/Onboarding.tsx` (full-screen wizard), `app/DemoMark.tsx` (header badge, banners), `app/ResetDialog.tsx`, remaining-steps card on Beranda, Data sekolah "Mulai ulang", CONTOH stamp on paper and `/k/:token`; `onboarding.test.ts`; check and test green; browser check at 1280 and 360 px on a separate local state.
- 2026-12-06: a test deploy ran out of the free daily write quota (100,000 rows) on the large sample data (about 170,000 rows written). The wizard now offers only the small one (about 25,000) with a quota note; `besar` stays for `bun run seed`. The two seeding tests in `onboarding.test.ts` get a 120 s timeout (the 5 s default failed on the release runner).
- 2026-12-07: the sample data was slow on a deployed Worker: about 1,300 requests from the browser, mostly one after another, while the work itself takes 2.5 s locally. Payments and savings entries now go in batches of up to 250 (`onboarding.ts` `demoBatch`, `POST /api/schoolpay/onboarding/demo-batch`) and the open lines per student are read 8 at a time: about 230 requests, about 90 in sequence. Rows written are unchanged.
- 2026-12-07: scholarships were refused on one-time types (a rule carried over from ahwal-pb), but students get reductions on uang gedung and daftar ulang too. Migration `schoolpay_0005_scholarship_once` rebuilds `schoolpay_scholarships` with nullable `start_month`/`end_month` (both or neither); `contract.ts` `scholarshipCovers` decides which lines a scholarship covers (server and drawer). A one-time type takes one scholarship per student, months sent for it are dropped (paste rows may carry them), a monthly one still needs months; copying to the next year matches name and kind; a type's kind is fixed once a scholarship uses it. Checked in the browser on the seeded local data (the migration kept its 89 scholarships) at 1280 and 360 px; the two test scholarships were deleted afterwards (their audit rows stay).
