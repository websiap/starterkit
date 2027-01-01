# QRIS Bridge — Handoff

## Where work stands

- Preparing release **0.1.4** (latest tag: `qris-bridge/v0.1.3`). Local commits only; not pushed, not tagged, not deployed.
- All three `DataTable` lists in `src/features/gb` now support phone cards below 640 px via `mobileCards`:
  - `invoices/app/InvoiceFeed.tsx` and `invoices/app/InvoiceList.tsx` share `InvoiceCard` so amount, unique code, and payment status are visible together right under the wrapped label and ID. Clicking the label opens `InvoiceSheet`; laptop tables are unchanged.
  - `callbacks/app/CallbackList.tsx` uses the default `mobileCards` layout; the delivery/invoice ID wraps inside cards and stays truncated on laptop screens. Failed rows keep their `Kirim ulang` action.
- `guide/public/Guide.tsx` (`src/project/theme.css`) stacks `.guide-table` rows below 640 px so error codes no longer break mid-word.
- Fixed 360 px horizontal overflow in `merchants/app/MerchantList.tsx` (added `min-w-0` on grid card `<Link>`) and `gobiz/admin/Connection.tsx` (used `NativeSelect`, added `min-w-0` on cards, stacked outlet picker controls on phones).
- Added upgrade test (`src/features/gb/upgrade.test.ts`) verifying all 14 starter migrations added since `qris-bridge/v0.1.3` apply cleanly without losing bridge data, and `src/features/gb/invoice-card.test.tsx` for `InvoiceCard` rendering.
- Added `src/project/release-notes.md` with `## 0.1.4` (including the migration backup warning).

## Next steps

- Review and push local commits on `usecase/qris-bridge`, then tag `qris-bridge/v0.1.4` when ready to release.
- Still unverified against the live GoBiz portal (see [PLAN.md](./PLAN.md)): OTP login from Cloudflare, live outlet list shape, and a real payment.

## What exists

- Spec: [SPEC.md](./SPEC.md)
- Architecture: [ARCHITECTURE.md](./ARCHITECTURE.md)
- Plan and tracking: [PLAN.md](./PLAN.md)
- Plugin & routes: `src/features/gb/` (`plugin.ts`, `merchants/`, `invoices/`, `callbacks/`, `gobiz/`, `overview/`, `guide/`, `live/`, `qris/`, `external/`).
- Project config: `src/project/` (`config.ts`, `installer.json`, `release-notes.md`, `theme.css`, `public.tsx`, `head.tsx`, `filters.ts`, `env.d.ts`).

## Good to know

- Worker/package name: `qris-bridge`, Durable Object class: `QrisBridgeDb` (exported in `src/durable-objects.ts`).
- Secrets required: `AUTH_PEPPER`, `DATA_KEY`, `SETTINGS_KEY` (generated locally in `.dev.vars` from `.dev.vars.example`).
- `disabled: ['home', 'notes']` in `src/project/config.ts`; `/admin` is the main dashboard and `/app` is a no-access note for non-admin accounts.
- `gb_invoices.label` has a SQLite `CHECK(length(label) <= 64)` constraint.
- On busy machines, run tests with `bun run test --maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` and a custom `TMPDIR`.
