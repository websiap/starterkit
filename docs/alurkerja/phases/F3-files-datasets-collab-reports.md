# F3 Files (R2), Data Sets, Collaboration & Reports

Goal: Deliver private R2 file storage (`FILES` binding) for `file` widgets and `file_upload` fields, typed Data Sets with CSV/TSV import/export and DO-cached Dropdown lookup, realtime collaboration (comments, in-app notifications, WebSocket Hibernation), global `⌘+K` search, Reports (`ListSpec` + `DataTable` + Saved Views + CSV export), and an append-only Activity Log.

Status: done 2026-12-21 (`TC-09`–`TC-12` passing, Worker 319 KB gzipped, desktop 1280px & mobile 360px verified).

## Data

Migration `alurkerja_0004_phase3` (append-only, plugin `alurkerja`):
- `ak_files`: metadata for private R2 objects (`r2_key`, `owner_id`, `workflow_id`, `run_id`, `task_key`, `widget_key`, `filename`, `content_type`, `size_bytes`, `created_at`).
- `ak_data_sets` & `ak_data_set_rows`: structured reference tables with typed columns (`text`, `number`, `date`, `select`, `email`, `url`), indexed `search_text`, and DO `WeakMap` lookup cache.
- `ak_comments`: comments on `run`, `task_run`, or `page` with soft delete (`deleted_at`).
- `ak_notifications`: per-user in-app notifications with unread badge counts.
- `ak_saved_views`: `org` and `private` report filter/column presets.
- `ak_activity_log`: append-only audit trail across core mutations.

## Rules

- **R2 Files (`files.ts`, `uploads.ts`)**: `alurkerja.maxUploadMb` setting (default 25 MB, max 95 MB); MIME allowlist + magic-byte checks reject HTML/SVG/spoofed/empty/oversized files with `"Ukuran atau jenis file tidak didukung."`; unauthorized downloads return `404`; private user uploads live under `users/<ownerId>/...` and are purged on `userDeleted`; `/admin/backup` renders `R2BackupNote` via `backupNote` (`TC-09`).
- **Data Sets (`datasets.ts`)**: `guest` receives `404` on Data Set routes (while assigned runs still hydrate `lookupOptions`); `PasteImport` runs server `preview` + atomic `commit`; Dropdown fields bound to `dataSetLookup` validate against live DO-cached column values invalidated synchronously on writes (`TC-10`).
- **Reports & Saved Views (`reports.ts`)**: `ListSpec` + `DataTable` with indexed filters, `assigned=me` via `ak_task_assignees` (including group membership), `overdue=1`, custom `values_json` field columns, Saved Views (`org` for admin/builder, `private` isolated per owner), and RFC 4180 CSV export with UTF-8 BOM + formula neutralization (`TC-11`).
- **Comments, Notifications, Realtime, Search & Activity Log (`collab.ts`, `realtime.ts`, `activity.ts`)**: WebSocket Hibernation (`tag: 'alurkerja'`, `init` ping/pong auto-response, zero writes in WS hooks, `afterWrite` short invalidation broadcasts filtered per socket without leaking content); global search (`⌘+K`) respects role/scope isolation; append-only `/admin/activity` is admin-only (`TC-12`).

## Screens

- `/app/datasets`, `/app/datasets/:id` — Data Set manager, column editor, row CRUD, `PasteImport`, `CopyTsv`, CSV export.
- `/app/reports` — Saved Views rail, `DataTable` with workflow/assignee/overdue/custom-field filters, CSV export.
- `/admin/activity` — Admin append-only Activity Log `DataTable`.
- `/app/workflows/:id`, `/app/runs/:id`, `/app/pages` — `file` widget, `file_upload` field, Dropdown Data Set lookup, and `CommentsPanel`.
- Top bar — `NotificationBell` (with `useLive` WebSocket) + `⌘+K` global search; `/admin/backup` — `R2BackupNote`.

## Steps

1. [x] Configure R2 `FILES` binding (`wrangler.jsonc`, `src/project/env.d.ts`), `alurkerja.maxUploadMb` setting, and Phase 3 `contract.ts`.
2. [x] Add migration `alurkerja_0004_phase3` and DO modules (`activity.ts`, `realtime.ts`, `datasets.ts`, `files.ts`, `collab.ts`, `reports.ts`), wired into `runs.ts`, `workflows.ts`, `pages.ts`, and `plugin.ts`.
3. [x] Add `uploads.ts`, `csv.ts`, 20 Phase 3 API routes, and `phase3.test.ts` (`TC-09`–`TC-12`).
4. [x] Build `DataSets.tsx`, `Reports.tsx`, `ActivityLog.tsx`, `CommentsPanel.tsx`, `NotificationBell.tsx`, `R2BackupNote.tsx`, `live.ts`, wire `client.ts` (`header`, `backupNote`, `commands`, `search`), and integrate into `WorkflowBuilder`, `RunDetail`, and `Pages`.
5. [x] Run `bun run init-project --check`, `bun run check`, `bun run test`, `bun run build`, and browser verification at 1280px and 360px.
