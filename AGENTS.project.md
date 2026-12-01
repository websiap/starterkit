# Project notes: family (Rumah Kita)

A shared household app (money, chores, meals, stock, agenda, couple, optional worship) sold to many families from
one deployment. Each family is an isolated data set inside the one `Db`.

Read in this order: [docs/family/HANDOFF.md](docs/family/HANDOFF.md), this file,
[docs/family/SPEC.md](docs/family/SPEC.md), [docs/family/PLAN.md](docs/family/PLAN.md). The UX reference is
`docs/family/prototype/index.html` (open it in a browser; sample data only).

## Rules

- Reference products (seruma.app, ahluna.app, rumiq.id) are for behaviour only. Copy no text, prompts, recipes,
  images, names, or styles from them.
- Plugins: `family` (core: families, members, invites, plan, claims, jobs/alarm, push, Beranda), `money`, `house`,
  `agenda`, `couple`, `worship`. Tables, migrations, and RPC methods start with the plugin name.
- **Family isolation:** routes pass the session's user id only. `server.ts` resolves the family with `familyOf`
  (`src/features/family/access.ts`) in the same synchronous block as the query or write. Never accept a family id
  from the client. Another family's record answers 404.
- Every write also calls `assertCanWrite` (trial/lifetime state, module on) before writing, with no `await` between.
- `family` is the only plugin with an `alarm`; other plugins schedule work by inserting `family_jobs` rows in the
  same transaction as their write.
- Amounts are whole rupiah integers. Dates are `YYYY-MM-DD` in the family timezone.
- Files live in R2 (`FILES`) under `<plugin>/<family_id>/...`, served only through the authenticated route.
- Operators (`users.role = 'admin'`) manage plans and payments; they do not read families' records.

## Domain terms

| Code | UI | Meaning |
|---|---|---|
| family | Rumah | One household's shared data set. |
| owner / member | Pemilik / Anggota | Roles inside a family (`family_members.role`). |
| operator | Pengelola | Starter admin who runs the service. |
| invite | Undangan | Single-use join link, 7 days. |
| claim | Klaim pembayaran | Proof of a manual payment, verified by an operator. |
| wallet | Dompet | Cash, bank, e-wallet, or card. |
| entry | Transaksi | Income, expense, or transfer. |
| bill | Tagihan | Recurring bill with a due day. |
| chore | Tugas | Household task, maybe repeating. |
| stock | Stok | Kitchen item with a minimum and expiry. |
