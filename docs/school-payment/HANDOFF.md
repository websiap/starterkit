# Handoff: school-payment

## Where the work stands (2026-12-04)

- Branch `usecase/school-payment` in the worktree `../websiap-starterkit-school-payment`, made from `main` at `b3672026`. `bun run init-project school-payment` has run (alias `SchoolPaymentDb`). Committed locally, **not pushed**.
- Only documents exist: [SPEC.md](SPEC.md) (draft) and [PLAN.md](PLAN.md) (draft). No code yet.

## Next

1. The user reviews SPEC.md and answers its open questions (§12).
2. PLAN phase 0: project config, plugin skeleton, migration, seed.

## What exists

- Source project for the domain: `/home/fadlee/Projects/ahwal-pb` (the user's, code may be reused). Useful places:
  - `pocketbase/src/lib/payments/signedPaymentTransaction.ts`: cashier validation and signed (overpaid) lines.
  - `pocketbase/src/lib/payments/savingsSettlement.ts`: paying invoices from savings in one transaction.
  - `pocketbase/src/hooks/transactions/savingsTransactionGuard.ts`, `lib/transactions/transactionStatus.ts`: savings rules, voids.
  - `pocketbase/src/lib/finance/invoiceSync.ts`, `tunggakanPure.ts`, `scholarshipRulesPure.ts`, `scholarships/scholarshipsPure.ts`, `paymentReceiptPure.ts`.
  - `frontend/src/features/payments/lib/*` (pure, with tests), `RecordPaymentPage.tsx`, `features/savings/`.
  - Specs: `docs/tasks/prd-pencatatan-pembayaran-v1.md`, `docs/specs/savings-table-separation.md`, `docs/superpowers/specs/2026-07-25-overpaid-payment-cart-design.md`, `2026-08-28-portal-savings-payment-design.md`, `2026-11-17-beasiswa-design.md`, `2026-10-13-laporan-tunggakan-design.md`.
- Starter-side reference: `origin/usecase/bimbel` (`billing.ts`, `payments.ts`, `cash.ts`, `access.ts`, `audit.ts`, receipts and counters); `origin/usecase/donations` for proof uploads.

## Good to know

- Local dev account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
