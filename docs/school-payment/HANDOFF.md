# Handoff: school-payment

## Where the work stands (2026-12-04)

- Branch `usecase/school-payment` in the worktree `../websiap-starterkit-school-payment`, made from `main` at `b3672026`; alias `SchoolPaymentDb`. Committed locally, **not pushed** (no upstream set; push needs the user's word).
- SPEC approved (decisions in SPEC §11, no open questions). Visual reference: the private interactive prototype https://claude.ai/artifact/V5hyzGdmtD2pkMiYABLEQ3 (one interactive artboard; roles Bendahara / Kasir / Wali).
- **PLAN phase 0 is done**: project config, plugin `src/features/schoolpay/` with migration `schoolpay_0001_core`, settings, number formats, role check (`/api/schoolpay/me`), Beranda placeholder.
- **PLAN phase 1 is done**: academic years, classes, payment methods, cashier accounts (page Data sekolah), students with enrollments, paste import and the year-end move (page Siswa), audit writer and Log audit page. `bun run check` and `bun run test` green; browser check at 1280 and 360 px clean.

## Next

PLAN phase 2, in order: the seed script first (bimbel's `seed.ts` drives the HTTP API: a year, classes, about sixty students via `/api/schoolpay/students/import`, then payment types and invoices once they exist), payment types per year with grade tariffs and copy from the previous year, invoice generation with preview (port ahwal-pb `planInvoiceTariffs`), the student invoice page, tariff changes and invoice cancel.

Notes for phase 2:
- A student's grade for a year comes from the enrollment's class (`schoolpay_enrollments` → `schoolpay_classes.grade`); a student without a class that year gets no invoice.
- Students with status `lulus`/`keluar` or archived get no new invoices.
- Changing a student's class in the form (`updateStudent`) only moves the enrollment; decide in phase 2 whether existing invoices follow the new grade tariff (probably not: tariff changes are explicit, SPEC 5.3).

## What exists

- `src/features/schoolpay/`: `plugin.ts`, `masters.ts` (years, classes, methods; `activeYearId`), `staff.ts` (cashiers), `students.ts` (students, enrollments, import, year-end move), `audit.ts` (`writeAudit`, list), `migrations.ts` (all core tables; the portal's come in phase 8 as a new migration), `settings.ts`, `numbers.ts` (format check, period, render; tested), `contract.ts` (types, parsers, `rupiah`), `access.ts` (`actorOf`, `allow`, `meOf`), `http.ts` (`reply`, `userId`, `idParam`, `body`, `search`, `yearQuery`), `client.ts`, `app/` (`Home`, `Students`, `StudentForm`, `PromotionDialog`, `Masters`, `Audit`, `fields`, `Leave`, `me.ts`), `routes/` (`api/schoolpay/{me,years,classes,methods,cashiers,students,audit}`, `app/{siswa,data-sekolah,audit}`, public `/` → `/app`, `/app`, `/admin` → `/app`), `test-support.ts`, tests.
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

- Local data in this worktree has years 2026/2027 (active, class 7A, three students) and 2027/2028 (class 8A, one student moved).
- Dev: `bun run dev -- --port 5181 --strictPort` (port 5199 is taken by another project). Local account `admin` / `Password123!@#` exists in this worktree's `.wrangler/state`. Stop the dev server by its PID (`ss -ltnp | grep :5181`), not `pkill`.
- Browser checks: `playwright-core` 1.64 from `/home/fadlee/Projects/alislamu-smp/node_modules`, launched with `executablePath` `~/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell` (its own browser download does not match). The setup and login password fields are `input[type=password]` (the label also matches the show-password button).
