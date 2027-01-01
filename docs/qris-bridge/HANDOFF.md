# QRIS Bridge — Handoff

## Where work stands

- Preparing release **0.1.5** (latest tag: `qris-bridge/v0.1.4`). Local commits only; not pushed, not tagged, not deployed.
- Admin sidebar entries are now grouped into headings without changing names, icons, addresses, or order within each group:
  - **Menu** (default): Beranda (`/admin`).
  - **Pembayaran** (`group: 'Pembayaran'` in `src/features/gb/client.ts`): Merchant, Tagihan, Koneksi GoBiz.
  - **Sistem** (`nav.group` in `src/project/config.ts`): Pengguna, Pengaturan, Logo & aplikasi, Backup.
  - **Bantuan**: Panduan API (external link, unchanged).
- Updated `src/project/release-notes.md` with `## 0.1.5`.
- Updated [PLAN.md](./PLAN.md): the owner has received a real payment with this app (stated 2027-01-01). No new database migrations since `qris-bridge/v0.1.4`.

## Next steps

- Review and push local commits on `usecase/qris-bridge`, then tag `qris-bridge/v0.1.5` when ready to release.
- Still unverified against the live GoBiz portal (see [PLAN.md](./PLAN.md)): OTP login from Cloudflare and live outlet list shape.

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
