# Project notes: family (Keluarga Kita)

A self-hosted household app (money, chores, meals, stock, assets, agenda, couple, optional assistant; worship after v1). One deployment serves
one family, installed into the family's own Cloudflare account. No multi-tenancy, trial, price, or payment.

Read in this order: [docs/family/HANDOFF.md](docs/family/HANDOFF.md), this file,
[docs/family/SPEC.md](docs/family/SPEC.md), [docs/family/PLAN.md](docs/family/PLAN.md). The UX reference is
`docs/family/prototype/index.html` (open it in a browser; sample data only).

## Rules

- Reference products (seruma.app, ahluna.app, rumiq.id) are for behaviour only. Copy no text, prompts, recipes,
  images, names, or styles from them.
- Plugins: `family` (core: settings, module switches, Beranda, quick add, activity, jobs/alarm, push), `money`,
  `house`, `assets` (taxes, servicing, warranty, value), `agenda`, `couple`, `ai` (assistant), `worship`. Tables, migrations, and RPC methods start with the plugin name.
- Roles are the starter's: `admin` (Pengelola rumah) and `member` (Anggota). Data is shared by every signed-in
  account except personal wallets, the couple module, and per-member preferences, which `server.ts` checks.
- Accounts are made by invitation (`/gabung/<token>`, SPEC 3.1); public signup stays closed. `familyJoin` checks the
  invite and creates the account in one synchronous transaction after hashing the password.
- Every write checks that its module is enabled before writing, with no `await` between.
- Realtime (SPEC 4.2) is part of every screen: the `family` plugin's `afterWrite` sends only
  `{t, m: <module>, by}` to open sockets and the client refetches. Never put record contents on the socket. Every
  query key starts with its module name so invalidation works.
- `family` is the only plugin with an `alarm`; other plugins schedule work by inserting `family_jobs` rows in the
  same transaction as their write.
- Every screen operation is also a tool in the plugin's `tools.ts`. The assistant (`Chat` Durable Object, per
  member) and MCP call only those tools, with the member's identity; never give the agent its own write path.
  Recipes, meal plan, and shopping follow `usecase/ai-agent-meal-helper`'s shape, shared by the family.
- Amounts are whole rupiah integers. Dates are `YYYY-MM-DD` in the family timezone.
- Files live in R2 (`FILES`) under `<plugin>/...`, served only through the authenticated route.
- No project secret unless the installer can generate it; the VAPID key pair lives in the database.

## Domain terms

| Code | UI | Meaning |
|---|---|---|
| admin / member | Pengelola rumah / Anggota | Starter roles, relabelled. |
| invite | Undangan | Single-use join link, 7 days, token stored as a hash. |
| module | Modul | A plugin the family turns on or off. |
| wallet | Dompet | Cash, bank, e-wallet, or card; shared or personal. |
| entry | Transaksi | Income, expense, or transfer. |
| bill | Tagihan | Recurring bill with a due day. |
| chore | Tugas | Household task, maybe repeating. |
| stock | Stok | Kitchen item with a minimum and expiry. |
| recipe | Resep | Structured ingredients that scale with servings. |
| asset | Aset | Something the family owns: vehicle, property, electronics, gold. Value entered by hand. |
| schedule | Jadwal | Recurring need of an asset (tax, service, insurance): every N months or km. |
| record | Riwayat | What was done to an asset, with cost; "Selesai" on a schedule writes one. |
| assistant | Asisten | In-app chat agent; off by default; family's own provider. |
| tool | (none) | One operation in `tools.ts`, shared by MCP and the assistant. |
