# Handoff: school-payment

## Where the work stands (2026-12-04)

- Branch `usecase/school-payment` in the worktree `../websiap-starterkit-school-payment`, made from `main` at `b3672026`; alias `SchoolPaymentDb`. Committed locally, **not pushed** (no upstream set; push needs the user's word).
- SPEC approved (decisions in SPEC §11, no open questions). Visual reference: the private interactive prototype https://claude.ai/artifact/V5hyzGdmtD2pkMiYABLEQ3 (one interactive artboard; roles Bendahara / Kasir / Wali).
- **PLAN phase 0 is done**: project config, plugin `src/features/schoolpay/` with migration `schoolpay_0001_core`, settings, number formats, role check (`/api/schoolpay/me`), Beranda placeholder. `bun run check` and `bun run test` green; browser check at 1280 and 360 px clean.

## Next

PLAN phase 1: academic years, classes, payment methods, cashier accounts; students table, form, status, archive, paste import, enrollments, year-end move; audit writer and page.

## What exists

- `src/features/schoolpay/`: `plugin.ts` (only `schoolpayMe` so far), `migrations.ts` (all core tables; the portal's come in phase 8 as a new migration), `settings.ts`, `numbers.ts` (format check, period, render; tested), `contract.ts` (types, parsers, `rupiah`), `access.ts` (`actorOf`, `allow`, `meOf`), `http.ts` (`reply`, `userId`, `idParam`, `body`), `client.ts`, `app/` (`Home`, `Leave`, `me.ts`), `routes/` (`api/schoolpay/me`, public `/` → `/app`, `/app`, `/admin` → `/app`), `test-support.ts`, tests.
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, role labels Bendahara / Staf.
- Domain source: `/home/fadlee/Projects/ahwal-pb` (the user's; code may be reused). Useful places:
  - `pocketbase/src/lib/payments/signedPaymentTransaction.ts`: cashier validation and signed (overpaid) lines.
  - `pocketbase/src/lib/payments/savingsSettlement.ts`: paying invoices from savings in one transaction.
  - `pocketbase/src/hooks/transactions/savingsTransactionGuard.ts`, `lib/transactions/transactionStatus.ts`: savings rules, voids.
  - `pocketbase/src/lib/finance/invoiceSync.ts`, `tunggakanPure.ts`, `scholarshipRulesPure.ts`, `scholarships/scholarshipsPure.ts`, `paymentReceiptPure.ts`.
  - `frontend/src/features/payments/lib/*` (pure, with tests), `RecordPaymentPage.tsx`, `features/savings/`.
  - Specs: `docs/specs/savings-table-separation.md`, `docs/superpowers/specs/2026-07-25-overpaid-payment-cart-design.md`, `2026-11-17-beasiswa-design.md`, `2026-10-13-laporan-tunggakan-design.md`.
- Starter-side reference: `origin/usecase/bimbel` (students, promotion, billing, receipts, counters, audit, seed, paste import); `origin/usecase/donations` for proof uploads.

## Good to know

- Dev: `bun run dev -- --port 5181 --strictPort` (port 5199 is taken by another project). Local account `admin` / `Password123!@#` exists in this worktree's `.wrangler/state`. Stop the dev server by its PID (`ss -ltnp | grep :5181`), not `pkill`.
- Browser checks: `playwright-core` 1.64 from `/home/fadlee/Projects/alislamu-smp/node_modules`, launched with `executablePath` `~/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell` (its own browser download does not match). The setup and login password fields are `input[type=password]` (the label also matches the show-password button).
