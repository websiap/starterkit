# Event management project notes

Read with `AGENTS.md`. The spec is `docs/event/SPEC.md`, the phases and progress `docs/event/PLAN.md`.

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
