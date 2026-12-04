# Handoff: school-payment

## Where the work stands (2026-12-04)

- Branch `usecase/school-payment` in the worktree `../websiap-starterkit-school-payment`, made from `main` at `b3672026`; alias `SchoolPaymentDb`. Committed locally, **not pushed** (no upstream set; push needs the user's word).
- SPEC approved (decisions in SPEC §11, no open questions). Visual reference: the private interactive prototype https://claude.ai/artifact/V5hyzGdmtD2pkMiYABLEQ3 (one interactive artboard; roles Bendahara / Kasir / Wali).
- **PLAN phase 0 is done**: project config, plugin `src/features/schoolpay/` with migration `schoolpay_0001_core`, settings, number formats, role check (`/api/schoolpay/me`), Beranda placeholder.
- **PLAN phases 1 to 7 are done**. Phase 7: reports (daily cash, arrears up to a month, savings balances; copy and print) and Beranda cards. Phase 6: scholarships (categories, month ranges without overlap, lines retariffed in the same write with an overpaid preview, recap, paste import; page Beasiswa). Phases 3–5: cashier with the signed cart (overpaid lines for the bendahara; net > 0 / = 0 / < 0), pay from or deposit into savings in the same write, receipts (A5 print, reprint mark, WhatsApp link to public `/k/:token`), voids, transaction list, savings (deposit, withdrawal, running balance, slip and statement print, voids). Earlier phases (phase 2: payment types, invoice generation, student page, tariff changes, cancel, seed script). Phase 1: academic years, classes, payment methods, cashier accounts (page Data sekolah), students with enrollments, paste import and the year-end move (page Siswa), audit writer and Log audit page. `bun run check` and `bun run test` green; browser check at 1280 and 360 px clean.

## Next

PLAN phase 8, the guardian portal (SPEC 9): a new migration (guardians linking member accounts to students, payment requests and their lines, `request_id` on transactions); the bank accounts setting; login by phone number; portal pages (invoices, receipts, savings of each linked student); manual transfer request with a proof image (starter `upload`, approach of `usecase/donations`); staff queue to approve (re-check every line and record a normal transaction in one write), reject with a reason, and guardian cancel. `dashboard()` in `reports.ts` returns `pendingRequests: 0` until then; Beranda already links to `/app/verifikasi` when it is above 0. The user asked to continue until everything is done.

## What exists

- `src/features/schoolpay/`: `plugin.ts`, `masters.ts` (years, classes, methods; `activeYearId`), `staff.ts` (cashiers), `students.ts` (students, enrollments, import, year-end move; `studentById`), `types.ts`, `invoices.ts` (`reducedTariff`, `invoicesOf`), `seed.ts`, `time.ts`, `cashier.ts` (pay, receipts, voids, transaction list), `counter.ts` (`nextNumber`, `receiptToken`), `savings.ts` (ledger, `balanceOf`, `insertEntry`, `dateFor`, `mayVoid`), `scholarships.ts`, `reports.ts`, `words.ts`, `wa.ts`, `audit.ts` (`writeAudit`, list), `migrations.ts` (all core tables; the portal's come in phase 8 as a new migration), `settings.ts`, `numbers.ts` (format check, period, render; tested), `contract.ts` (types, parsers, `rupiah`), `access.ts` (`actorOf`, `allow`, `meOf`, `today`, `schoolOf`), `http.ts` (`reply`, `userId`, `idParam`, `body`, `search`, `yearQuery`), `client.ts`, `app/` (`Home`, `Students`, `StudentDetail`, `StudentExtras` (payments, cashier and savings links), `Cashier` (`searchStudents`), `ReceiptPage` (`PRINT_A5`, `printSoon`, `longDate`), `Savings` (`SavingsPanel`), `Payments`, `Scholarships`, `Reports`, `Home` (dashboard), `Types`, `labels` (`LineBadge`, `Money`), `StudentForm`, `PromotionDialog`, `Masters`, `Audit`, `fields`, `Leave`, `me.ts`), `routes/` (`api/schoolpay/{me,years,classes,methods,cashiers,students,types,invoices,cashier,payments,savings,scholarships,scholarship-categories,reports,dashboard,audit}`, `app/{beasiswa,laporan,kasir,transaksi,tabungan,kuitansi/[id],siswa,siswa/[id],jenis-pembayaran,data-sekolah,audit}`, public `/k/:token`, public `/` → `/app`, `/app`, `/admin` → `/app`), `test-support.ts`, tests.
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, role labels Bendahara / Staf.
- Domain source: `/home/fadlee/Projects/ahwal-pb` (the user's; code may be reused). Useful places:
  - `pocketbase/src/lib/payments/signedPaymentTransaction.ts`: cashier validation and signed (overpaid) lines.
  - `pocketbase/src/lib/payments/savingsSettlement.ts`: paying invoices from savings in one transaction.
  - `pocketbase/src/hooks/transactions/savingsTransactionGuard.ts`, `lib/transactions/transactionStatus.ts`: savings rules, voids.
  - `pocketbase/src/lib/finance/invoiceSync.ts`, `tunggakanPure.ts`, `scholarshipRulesPure.ts`, `scholarships/scholarshipsPure.ts`, `paymentReceiptPure.ts`.
  - `frontend/src/features/payments/lib/*` (pure, with tests), `RecordPaymentPage.tsx`, `features/savings/`.
  - Specs: `docs/specs/savings-table-separation.md`, `docs/superpowers/specs/2026-07-25-overpaid-payment-cart-design.md`, `2026-11-17-beasiswa-design.md`, `2026-10-13-laporan-tunggakan-design.md`.
- Tests: `test-support.ts` `world()` gives `get` and `send(method, path, body, cookie)`; the bootstrap admin's username is `owner`.
- Starter-side reference: `origin/usecase/bimbel` (students, promotion, billing, receipts, counters, audit, seed, paste import); `origin/usecase/donations` for proof uploads.

## Good to know

- Local data in this worktree has years 2026/2027 (active, class 7A, three students, SPP and Uang Gedung invoiced, payments, savings entries and a scholarship (category Yatim) for Budi) and 2027/2028 (class 8A, one student moved). `bun run seed` refuses it (a year exists); use a fresh `.wrangler/state` only if the user agrees.
- Thin routes can be generated: a scratch script took `path|METHOD|rpc|args|doc` lines; it is not in the repo, so write routes by hand or recreate it.
- Dev: `bun run dev -- --port 5181 --strictPort` (port 5199 is taken by another project). Local account `admin` / `Password123!@#` exists in this worktree's `.wrangler/state`. Stop the dev server by its PID (`ss -ltnp | grep :5181`), not `pkill`.
- Browser checks: `playwright-core` 1.64 from `/home/fadlee/Projects/alislamu-smp/node_modules`, launched with `executablePath` `~/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell` (its own browser download does not match). The setup and login password fields are `input[type=password]` (the label also matches the show-password button).
