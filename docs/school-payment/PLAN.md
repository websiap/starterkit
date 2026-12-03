# School payment implementation plan

Status: draft, waiting for the user's review of [SPEC.md](SPEC.md) and its open questions (§12). Nothing is built yet.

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
- [ ] `src/project/config.ts`: `appName`, `areas: 'combined'`, `disabled: ['notes']`, `roleLabels` (`admin` → "Bendahara", `member` → "Staf").
- [ ] Plugin skeleton `src/features/schoolpay/`: `plugin.ts`, `settings.ts` (school name, address, timezone, receipt paper and footer, bank accounts), `contract.ts`, `client.ts`, `access.ts`, migration `schoolpay_0001_core` with every table of SPEC §3 except the portal's.
- [ ] Seed script (as bimbel's): a year, classes, about sixty students, payment types, invoices.

Exit: admin sees an empty dashboard; an unlinked member sees "belum ditautkan"; `init-project --check` passes.

### 1. Masters and students
- [ ] Academic years, classes, payment methods (savings method seeded), cashier accounts.
- [ ] Students table, form, status, archive, paste import; enrollments; year-end move.
- [ ] Audit writer and page.

### 2. Payment types and invoices
- [ ] Types per year with grade tariffs; copy from the previous year.
- [ ] Invoice generation with preview (port `planInvoiceTariffs`).
- [ ] Student invoice page (lines in school order, states of SPEC §5.4).
- [ ] Tariff changes, single and bulk, with the overpaid preview; invoice cancel.

### 3. Cashier and receipts
- [ ] Cashier page: student picker, cart, method, total; `schoolpayPay` (port `validateItems`).
- [ ] Counter, receipt page (print layouts), public `/k/:token`, WhatsApp link.
- [ ] Void with the cashier/admin rule.

### 4. Savings
- [ ] Deposit, withdrawal, balance, history with running balance, statement print.
- [ ] Pay from savings in the cashier (one write).
- [ ] Void rules (balance stays ≥ 0).

### 5. Overpaid balances
- [ ] Negative lines in the cart (admin), net > 0 / = 0 / < 0, refund or deposit to savings.
- [ ] Receipt wording for credit lines; tests for each case, including a tariff lowered after payment.

### 6. Scholarships
- [ ] Categories; scholarships with month ranges and overlap check; lines retariffed in the same write; overpaid preview.
- [ ] Recap and paste import.

### 7. Reports and dashboard
- [ ] Transactions, daily cash, arrears (port `tunggakanPure`), savings balances; export.
- [ ] Dashboard cards.

### 8. Guardian portal
- [ ] Guardian links and phone login; portal pages (invoices, receipts, savings).
- [ ] Manual transfer request with proof upload; staff queue, approve (re-check, one write), reject, cancel.

## Log

- 2026-12-04: analysed ahwal-pb's finance part; branch and worktree created; SPEC and PLAN drafted.
