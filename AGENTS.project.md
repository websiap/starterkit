# Project notes: GelarEvent (`usecase/event`)

Read with `AGENTS.md`. The spec is `docs/event/SPEC.md`, the phases and progress `docs/event/PLAN.md`.

- The name is GelarEvent only where people read the app's own name (user decision 2026-12-26; "Acara" until 0.3.2).
  "Acara" stays the word for an event. The branch, the plugin, the Worker `acara`, `AcaraDb`, the bucket, migrations,
  and routes never change: installed apps depend on them. The session cookie does follow the name (the starter derives
  it), so `src/project/worker.ts` still accepts `acara_session`.
- One organizer per Worker (`acara`, class `AcaraDb`). Everything is one plugin, `src/features/event/`: migrations
  `event_*`, RPC methods `event*`. `home` and `notes` are disabled; the plugin serves `/`, `/app`, and `/admin`
  (which redirects to `/app`). `areas: 'combined'`; roles read Pengelola (admin) and Petugas (member).
- Flows follow Hi.Events (AGPL; its `ee/` folders are proprietary). Copy no code, markup, styles, copy text, or
  assets from it, never read its `ee/` folders, and never use its name. Reimplement from the spec.
- Pages are built from the shared pieces in `src/ui/` (PageHeader, DataTable, RowActions, ConfirmDialog, EmptyState,
  FormSheet, StatCard, tabs). A component other projects could use goes to `src/ui/` on `main` first, then
  `bun run sync-main`; one that only fits events stays in the plugin, under `app/` (Tailwind scans `app/` and
  `admin/` only).
- Money is integer rupiah. Times are stored in UTC and shown in the event's time zone.
- Every check that guards stock and the write that depends on it run in one synchronous `write(...)`: no `await`
  between them (no overselling).
- The buyer's access is the order link (code plus secret token). Email is optional (SMTP, the starter's `mail` plugin):
  everything must work without it. Order emails are in `mails.ts`.
