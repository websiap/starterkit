# AlurKerja: requirements and design

Status: approved by the user on 2026-12-20 (updated 2026-12-20 with pre-Phase 1 refinements).

AlurKerja is a single-organization SOP, dynamic workflow, approval, and checklist platform built on `websiap-starterkit` for Cloudflare Workers (Free Plan) with one SQLite-backed Durable Object (`AlurkerjaDb`). It helps teams turn static procedures into tracked, repeatable workflow runs with conditional logic, approvals, versioned SOP pages, structured Data Sets, reports, MCP AI integration, schedules, and webhooks. Behaviour follows Process Street (behaviour only; never its code, text, or images).

Companions: [`spec-interactive.html`](spec-interactive.html) (optional overview) and [`prototypes/`](prototypes/index.html) (screens). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md).

## 1. Scope

In scope (phased; see `PLAN.md`):

- **UI language:** Indonesian (`id-ID`) for all user-facing text and API error messages; English for code, docs, and MCP tool descriptions.
- **Organization foundation:** `admin` / `builder` / `user` / `guest` roles (on screen: Admin, Penyusun, Anggota, Tamu), groups, timezone & date format settings, branding (`brand` plugin).
- **Library & Folders:** hierarchical folders in Organization Library (`org`) and Private Library (`private`); items may live in a folder or at the library root.
- **Workflow Builder & Runs:** 9 content/display widgets (`text`, `image`, `file`, `video`, `page`, `send_email`, `subtasks`, `embed`, `snippet`) and 12 form fields (`short_text`, `long_text`, `email`, `website`, `file_upload`, `date`, `numbers`, `dropdown`, `multi_choice`, `user`, `table`, `hidden`), `draft`/`published` versioning with diff, active runs pinned to their start version, Stop Tasks, Role Assignments (named role slots mapped to users or groups), Dynamic Due Dates (with business days computed in `alurkerja.timezone`), and `/app` as `Tugas Saya` (`My Work`).
- **Conditional Logic & Approvals:** pure JSON AST rule engine (`IF/AND/OR -> show/hide` fields or tasks, zero `eval`), task permissions, single/sequential/parallel approvals with audit trail and reopen/reject flow.
- **Pages (SOP Docs):** standalone versioned rich-text documents (TipTap JSON, validated server-side with pure TypeScript allowlist — never importing TipTap/ProseMirror in the Worker bundle), review cycles, embeddable via `page` widget.
- **Files (R2), Data Sets, Realtime Collaboration & Reports:** private R2 uploads, structured Data Sets with CSV/TSV import/export & Dropdown lookup, comments + in-app notifications via WebSocket Hibernation, global search (`⌘+K`), Reports Table + Saved Views + CSV export, append-only Activity Log.
- **MCP (Phase 4, right after Phase 3):** expose read/write tools via the starter's `mcp` plugin for SOPs, workflows, Data Sets, runs, tasks, and approvals (`admin`, `builder`, `user` only; `guest` is denied MCP access).
- **Scheduling, Public Forms, Outbound Email & Automations (Phase 5):** single `ak_jobs` queue + DO `alarm` hook (also invoking `mail` plugin's `deliverDue` and scheduling against `nextMailDue`), recurring schedules, reminders/snooze, public run links/standalone forms with rate limiting, batched bulk run creation, outbound `Send Email` (SMTP), REST API (`/api/v1/*`) + API keys + incoming/outgoing HMAC webhooks.
- **Optional Polish (Phase 6):** starter templates (Onboarding, SOP, Audit), rollup analytics charts, BYO-key AI workflow generator, 2–3 native connectors (Slack/Telegram/Google Sheets), PWA & Web Push.

Out of scope unless the user asks:

- **Code Tasks (arbitrary JavaScript execution):** blocked by Cloudflare Workers (`eval`/`new Function` disallowed; WASM sandboxes exceed Free Plan CPU/bundle budgets).
- **Multi-tenant SaaS:** billing, subscriptions, per-tenant DO sharding, custom domains per tenant.
- **Enterprise SAML SSO / SCIM / compliance certifications (HIPAA, SOC 2):** use Cloudflare Access (Zero Trust) in front of the Worker if SSO is required.
- **5,000+ native third-party connectors:** use outgoing webhooks to n8n/Zapier/Make/Flowkit instead.
- **Heavy server-side PDF/DOCX rendering or parsing:** use browser print-to-PDF or client-side text extraction.
- **Inbound email (*Run/Task via Email* via Cloudflare Email Routing):** deferred by user decision on 2026-12-20 (revisit after Phase 5).

### Where we deliberately differ from Process Street

- Single-org self-hosted deployment on Cloudflare Free Plan (no seat billing or trial limits).
- Built-in **MCP server** (Phase 4) lets AI agents act directly with the approving user's permissions (`admin`, `builder`, `user`; never `guest`).
- Conditional logic runs deterministically from a JSON AST on both client and server (no Code Tasks).
- Outgoing email uses the admin's SMTP server (`mail` plugin, port 465/587); inbound email is deferred.

### Reuse from starter & sibling branches

- **From `main`:** `auth` (+ Google login), `settings` (+ AES-GCM secrets), `backup` (+ `WriteLock`, `rowlessTables`), `brand` (logo/PWA), `mail` (SMTP outbox + `nextMailDue`), `mcp` (OAuth + manual Bearer + `tools.ts` + `ToolConsent`), `src/server/list.ts` (`ListSpec`), `src/ui/` (`DataTable`, `LineEditor`, `Combobox`, `NumberInput`, `PasteImport`, `CopyTsv`, `DetailDrawer`, `FormPage`, `command/`).
- **Patterns to adapt (never import across branches):** `usecase/ruangtim` (TipTap JSON allowlist validation, R2 uploads + `userDeleted`, WebSocket Hibernation tag notifications, `alarm` job queue), `usecase/flowkit` (`steps(...)` outside lock, external connectors via `fetch()`), `usecase/hookline` (`serverApi` API keys + SHA-256 + scopes, HMAC outgoing webhooks + retries, audit log), `usecase/cms` (draft/published revisioning), `usecase/sapabot` (SQLite FTS5 search).

## 2. Roles and access

Access is enforced inside the Durable Object (`server.ts`). A record the user cannot view returns `404` so its existence never leaks.

The starter's `users.role` (`admin` / `member`) stays intact: `admin` maps to org `admin`; `member` maps to org `builder`, `user`, or `guest` stored in `ak_memberships` (default `user` when missing). An `afterWrite` hook keeps `ak_memberships` synchronized when an admin changes `users.role` through the starter's `/admin/users` screen and invalidates the DO in-memory membership cache (`WeakMap<SqlStorage, ...>`). `client.ts` resolves the display label via `roleLabel` and hides unauthorized sidebar entries (including `/app/mcp` for `guest`) via `navVisible`. Setting the org role `admin` writes `users.role`, so it gives the full rights of a starter admin and asks for the acting admin's own password as the starter does (`setMemberRole`, `confirmAdmin`).

| Role | Sees | Changes |
|---|---|---|
| `admin` | Everything in org + org settings, API keys, webhooks, activity log, backup, MCP. | Everything, including roles, groups, org settings, deleting templates/runs. |
| `builder` | Org library, own private library, assigned/permitted runs, Data Sets, Pages, Reports, MCP (`/app/mcp`). | Create/edit/publish workflows, Pages, Data Sets, schedules; run workflows; complete permitted tasks; approve assigned gates. Cannot manage org settings/users/API keys. |
| `user` | Org published workflows, own private library, assigned/permitted runs, Pages, Data Sets (read or configured write), Reports of visible runs, MCP (`/app/mcp`). | Run permitted workflows, complete assigned/permitted tasks, approve assigned gates, comment, create ad-hoc personal tasks. |
| `guest` | Only workflow runs/tasks explicitly assigned to them (via `ak_task_assignees`, directly or by group) or shared via a valid Phase 5 share link. No access to Library, Pages, Data Sets, Reports, or MCP. | Only update/complete/comment on tasks explicitly assigned or shared to them. Cannot start runs, create items, or use MCP tools. |

## 3. Data model (prefix `ak_`)

All timestamps are UTC milliseconds (`INTEGER`). JSON columns are validated strictly on write in `contract.ts` / `server.ts`. Short-lived operational tables (`ak_rate_limits`, `ak_telegram_codes`) are registered in `rowlessTables` so `.sql` backups stay lean.

**Accounts and work:** an account that made something for the organization cannot be deleted, only deactivated (`409` with what holds it, `accounts.ts`). Foreign keys to `users` without a cascade do this for versions, revisions, runs, finished tasks, and approvals; the trigger `ak_users_keep_work` (`alurkerja_0007_keep_work`) does it for folders, workflows, pages, comments, schedules, share links, org saved views, files, and data sets. Deleted with an account are only its personal rows: role and group memberships, notifications, Telegram chat and code, API keys, personal tasks, and private saved views. The activity log keeps the name as text. A task assignment or a chosen person in a form is an ID without a foreign key: the row stays, the name does not.

### 3.1 Foundation (Phase 0)
- `ak_memberships`: `user_id` (PK, FK `users(id) ON DELETE CASCADE`), `org_role` (`admin`|`builder`|`user`|`guest`), `updated_at`. Cached in DO memory (`WeakMap<SqlStorage, Map<number, OrgMembership>>`) and invalidated on org/user writes.
- `ak_groups` & `ak_group_members`: named teams for collective role/task/permission assignments.

### 3.2 Library, Workflows & Runs (Phase 1–2)
- `ak_folders`: `id`, `parent_id` (nullable FK `ak_folders(id) ON DELETE RESTRICT`), `scope` (`org`|`private`), `owner_id` (FK `users(id) ON DELETE CASCADE`), `name`, `position`, `archived_at`, `created_at`, `updated_at`. Subfolders inherit the same `scope` and (for `private`) `owner_id`; cycles are rejected in `server.ts`.
- `ak_workflows`: `id`, `folder_id` (nullable FK `ak_folders(id) ON DELETE RESTRICT`), `scope` (`org`|`private`), `owner_id`, `title`, `emoji`, `description`, `published_version_id`, `draft_json` (`schemaVersion: 1` envelope), `status` (`active`|`archived`), `created_at`, `updated_at`.
- `ak_workflow_versions`: immutable `id`, `workflow_id` (FK `ak_workflows(id) ON DELETE CASCADE`), `version_no`, `schema_json` (`schemaVersion: 1`: tasks with immutable `key`, widgets/form fields with immutable `key`, `roleSlots`, `dueDateRule`, `rules` AST, `permissions`), `published_by`, `published_at`.
- `ak_workflow_runs`: `id`, `workflow_id`, `version_id` (pinned FK `ak_workflow_versions(id)`), `title`, `status` (`active`|`completed`|`archived`), `started_by`, `due_at`, `completed_at`, `values_json` (keyed by field `key`), `role_map_json` (maps template `roleSlot.key` to `{ type: 'user'|'group', id: number }`), `created_at`, `updated_at`.
- `ak_task_runs`: `id`, `run_id` (FK `ak_workflow_runs(id) ON DELETE CASCADE`), `task_key`, `position`, `title`, `kind` (`task`|`approval`), `is_stop`, `is_hidden` (computed from AST), `status` (`pending`|`completed`|`approved`|`rejected`), `due_at`, `snoozed_until`, `subtasks_done_json` (checked indices/keys per subtasks widget), `completed_by`, `completed_at`, `approval_json`.
- `ak_task_assignees`: relational assignment index (`task_run_id` FK `ak_task_runs(id) ON DELETE CASCADE`, `principal_type` CHECK(`'user'`|`'group'`), `principal_id`, PK `(task_run_id, principal_type, principal_id)`), indexed on `(principal_type, principal_id, task_run_id)`. Powers O(log N) `My Work`, dynamic group membership resolution, `guest` run visibility, and Reports *"Ditugaskan ke Saya"* without full-table JSON scans.
- `ak_approvals`: append-only decision log (`id`, `task_run_id`, `run_id`, `step_order`, `actor_id`, `decision` (`approved`|`rejected`), `note`, `created_at`).
- `ak_standalone_tasks`: personal ad-hoc tasks in `Tugas Saya` (`id`, `owner_id`, `title`, `body_json`, `due_at`, `snoozed_until`, `status`, `created_at`, `completed_at`).

### 3.3 Pages, Files, Data Sets, Collaboration & Audit (Phase 2–3)
- `ak_pages` & `ak_page_revisions`: `id`, `folder_id` (nullable FK `ak_folders(id) ON DELETE RESTRICT`), `scope`, `owner_id`, `title`, `current_version_no`, `content_json` (TipTap JSON), `review_cycle_days`, `next_review_at`, `status` (`draft`|`published`|`archived`), `updated_at`.
- `ak_files`: metadata for R2 objects (`id`, `r2_key`, `owner_id`, `run_id`, `task_key`, `widget_key`, `filename`, `content_type`, `size_bytes`, `created_at`).
- `ak_data_sets` & `ak_data_set_rows`: `id`, `name`, `columns_json`, `created_by`, `updated_at`; rows hold `data_json` (up to ~10k rows per Data Set recommended on Free Plan) with FTS/indexed lookup helpers.
- `ak_comments`: `id`, `entity_type` (`run`|`task_run`|`page`), `entity_id`, `author_id`, `body`, `created_at`, `deleted_at`.
- `ak_notifications`: `id`, `user_id`, `kind`, `title`, `href`, `read_at`, `created_at`.
- `ak_saved_views`: `id`, `owner_id`, `scope` (`org`|`private`), `name`, `query_string`, `columns_json`.
- `ak_activity_log`: append-only audit trail (`id`, `actor_id`, `actor_label`, `action`, `entity_type`, `entity_id`, `summary`, `meta_json`, `created_at`).

### 3.4 Jobs, Public Links, API Keys & Webhooks (Phase 5)
- `ak_jobs`: single queue table for `alarm` (`id`, `kind` (`schedule`|`run_batch`|`webhook`|`telegram`|`file_delete`), `ref_id`, `payload_json`, `run_at`, `attempts`, `last_error`, `created_at`; one row per schedule and per delivery). A finished job is deleted, so the table holds only work still to do.
- `ak_schedules`: recurring start of one workflow (`workflow_id`, `owner_id`, `title`, `role_map_json`, `rule_json` (`unit` day/week/month, `every`, `weekdays`, `monthDay`, `time`, `startDate`), `active`, `last_run_at`, `last_run_id`, `last_error`). Its next time is only in `ak_jobs`.
- `ak_share_links`: SHA-256 of the token of a public form (`form`), an incoming trigger (`hook`), or one task of one run (`task`); `label`, `workflow_id`, `run_id`, `task_key`, `created_by`, `expires_at`, `revoked_at`, `use_count`, `last_used_at`.
- `ak_rate_limits` (`rowlessTables`): fixed window counters for public links and incoming triggers (`key`, `count`, `reset_at`).
- `ak_api_keys`: `id`, `name`, `key_hash` (SHA-256), `prefix`, `scopes` (`read`|`write`), `created_by`, `revoked_at`, `last_used_at`.
- `ak_webhooks` & `ak_webhook_deliveries`: outbound endpoint URL, encrypted HMAC secret, event filter, retry status (`max 3` retries). Delivery log rows are pruned after 30 days.
- Reminder marks: `soon_notified_due` and `overdue_notified_due` (`ak_task_runs`, `ak_standalone_tasks`) and `review_notified_for` (`ak_pages`) hold the date a notice was sent for, so a changed date is told again.

### 3.5 Telegram (Phase 6)
- `ak_telegram_bot`: at most one row: `bot_id`, `username`, `token_enc` (encrypted with `SETTINGS_KEY`), `origin` (address links in messages start with), `last_error`, `last_error_at`.
- `ak_telegram_links`: the chat of a member (`user_id` PK, `chat_id`, `name`).
- `ak_telegram_codes` (`rowlessTables`): SHA-256 of a member's one-time link code, valid 15 minutes.

## 4. Features & key error messages (Indonesian)

1. **Roles & Groups (Phase 0):** Org admin manages `org_role` and groups. Last active admin cannot be demoted (`"Admin aktif terakhir tidak dapat diturunkan perannya."`). Duplicate group name fails with `"Nama grup sudah digunakan."`.
2. **Library & Folders (Phase 1):** CRUD folders (`org`/`private`), move items, archive. Child folder must share parent's `scope` and `owner_id`; moving a folder into itself or a descendant fails with `"Folder tidak dapat dipindahkan ke dalam dirinya sendiri."`. Deleting a non-empty folder (containing subfolders, workflows, or pages) fails with `"Folder masih berisi item. Pindahkan atau hapus isinya terlebih dahulu."`.
3. **Workflow Builder & Versioning (Phase 1–2):** Edit draft freely, auto-save draft, **Compare with published** diff, **Publish** creates immutable version. Invalid field key/duplicate key returns `"Kode isian harus berbeda untuk setiap isian, dan hanya memakai huruf kecil, angka, dan garis bawah."`. Publishing a workflow with zero tasks fails with `"Tambahkan minimal satu tugas sebelum menerbitkan alur kerja."`.
4. **Workflow Runner, Stop Task, Reopen & Dynamic Due Dates (Phase 1):** Pin `version_id` at start. Starting a run on an unpublished workflow fails with `"Terbitkan alur kerja terlebih dahulu sebelum dijalankan."`. Completing a task below an incomplete Stop Task fails with `"Selesaikan tugas penghenti di atas terlebih dahulu."`. Missing required fields fails with `"Lengkapi semua isian wajib sebelum menyelesaikan tugas."`. Reopening a completed task on a completed run moves the run back to `active` (`completed_at = NULL`). Dynamic due dates compute relative to run start, prior task completion (recalculated when that prior task completes), or date form field, with optional weekend skipping evaluated in `alurkerja.timezone`.
5. **Tugas Saya (`/app`, Phase 1):** `/app` opens directly into `Tugas Saya`, combining assigned `ak_task_runs` (via `ak_task_assignees`) and personal `ak_standalone_tasks`, grouped by due-date buckets computed in `alurkerja.timezone` (Terlambat, Hari ini, Minggu ini, Mendatang, Tanpa tenggat), with snoozed tasks (Phase 5) in a group of their own, `Ditunda`.
6. **Conditional Logic AST (Phase 2):** Supports `AND`/`OR` groups over `is`, `is_not`, `contains`, `not_contains`, `is_empty`, `is_not_empty`, `gt`, `lt`, `in` to `show`/`hide` widgets or tasks. Hidden required fields are not required on completion; hidden Stop Tasks do not block downstream tasks.
7. **Approvals (Phase 2):** Supports `single`, `sequential`, and `parallel` approval steps. Unauthorized approver (not assigned to the active approval step and not an admin) receives `404` or `"Anda tidak memiliki akses untuk menyetujui tugas ini."`. Rejecting requires a reason (`"Cantumkan alasan penolakan."`), records an append-only row in `ak_approvals`, sets the run back to `active` if needed, and optionally reopens an upstream task.
    - **Restricted tasks:** a task with permission `restricted` exists only for the principals on its list and for admins. For everyone else (also the starter of the run or an assignee who is not on the list) the Durable Object leaves out its definition, field values, decisions, files, comments, notifications, live events, role slots, and progress, in every answer; acting on it answers `404`, writing its fields `403`. Reports and CSV leave its fields empty, decided per run by that run's version. Conditional Logic is still evaluated on all values: a rule on a restricted field is not sent, and its targets show as the server decided at the last save. A snippet elsewhere that names such a field shows `[field_key]`, as for an empty field. The same holds for the template (`Pustaka`, `alurkerja.workflowGet`, its files), except that whoever may edit the workflow reads all of it and everyone who may start it sees all role slots (user, 2026-12-23).
8. **Pages / SOP (Phase 2):** Rich-text TipTap JSON validated server-side by a pure-TS allowlist (never importing TipTap in Worker). Saves revision snapshots; optional review cycle schedules reminder in Phase 5.
9. **File Upload via R2 (Phase 3):** Private R2 bucket `FILES`, max 25 MB default (configurable setting, capped at 95 MB). Unsupported/oversized files rejected with `"Ukuran atau jenis file tidak didukung."`. `backupNote` informs admins R2 files are outside `.sql` backups. `userDeleted` removes objects left under `users/<id>/` (an account with files cannot be deleted). A replaced upload is deleted by the alarm (`file_delete` job) once the new one is stored (a run) or the draft with the new one is saved (a template), unless something still refers to it: another run, a version or draft, a link in a page, comment, note, or data set, or a finished task or decision recorded while it was there (`isReferenced`, `files.ts`).
10. **Data Sets (Phase 3):** Typed columns (`text`, `number`, `date`, `select`, `email`, `url`), CSV/TSV paste import & export, Dropdown lookup field referencing a Data Set column.
11. **Comments, Notifications & Realtime (Phase 3):** WebSocket Hibernation tagged `alurkerja` broadcasts short invalidation events (no DB writes in WS hooks). Global search via `⌘+K`.
12. **Reports & Saved Views (Phase 3):** `ListSpec` + `DataTable` with server-side search/filter/sort on indexed run columns (`workflow_id`, `status`, `due_at`, `started_by`, `created_at`, plus assignee filter via `ak_task_assignees`), optional custom form-field display columns extracted from `values_json`, Saved Views, and CSV export matching the active filter.
13. **MCP (Phase 4):** `src/features/alurkerja/tools.ts` exposes scoped tools using starter's `mcp` plugin, with Indonesian `consent` descriptions (`ToolConsent`):
    - Read (`mcp:read`): `alurkerja.workflowList`, `alurkerja.workflowGet`, `alurkerja.pageSearch`, `alurkerja.pageGet`, `alurkerja.dataSetList`, `alurkerja.dataSetQuery`, `alurkerja.runList`, `alurkerja.runGet`, `alurkerja.myWork`.
    - Write (`mcp:write`): `alurkerja.runStart`, `alurkerja.taskComplete`, `alurkerja.taskUpdateFields`, `alurkerja.approvalDecide`, `alurkerja.commentAdd`, `alurkerja.taskCreate`.
    - Every tool resolves `orgRole` and ownership via `user.id` inside `server.ts`. **`guest` accounts are denied all AlurKerja MCP tools** (`"Peran Tamu tidak bisa menghubungkan aplikasi AI (MCP)."`) and `/app/mcp` is hidden from `guest` via `navVisible`. No tool may manage org settings, API keys, webhooks, or user roles.
14. **Schedules, Public Forms, Outbound Email & Automations (Phase 5):** Details per rule: [`phases/F5-scheduling-forms-email-api.md`](phases/F5-scheduling-forms-email-api.md).
    - **Alarm:** one `alarm` hook drains `ak_jobs`, sends reminders, calls the `mail` plugin's `deliverDue(ctx)`, and sets the next alarm to the earliest of the next job, reminder, pruning, and `nextMailDue(sql)`.
    - **Schedules (`/app/automations`, `admin` and `builder`):** daily, weekly, or monthly at a time in `alurkerja.timezone`; a day the month does not have means its last day. Runs start as whoever saved the schedule last, with the version published at that time. A time missed while nothing ran starts one run. A start that is refused shows on the schedule and is told to the owner.
    - **Reminders and snooze:** assignees get an in-app notice `alurkerja.reminderHours` before the due date (default 24, 0 is off) and one when it passes; a page owner when a review is due. A snooze (`Tunda`) belongs to the task, not to a person: it holds the notices until 08:00 on the chosen day and lists the task under `Ditunda`.
    - **Public links (`/f/:token`, no account, no JavaScript):** a form link shows the first task that a stranger can fill in and starts a run; a task link (made on the run page) completes one task. No `hidden`, `user`, `table`, or `file_upload` fields, no approvals, no restricted tasks. A link acts with its creator's access and dies with it. The token is shown once. Limits: 20 sends per address and link in 10 minutes, 300 per link in an hour, 60 calls per trigger in a minute; above that 429 `"Terlalu banyak permintaan. Coba lagi beberapa saat."`.
    - **Run Multiple (`Jalankan banyak`):** up to 200 pasted rows, all checked before anything is saved, started in steps of 10; the starter is told when it is done.
    - **`Send Email` widget:** recipients, subject, and text with `{{field}}`, sent with a button or when the task is completed, through the `mail` outbox, at most 10 recipients. A value the sender may not see is never sent. A failed automatic mail does not block the task.
    - **REST API (`/api/v1/*`):** `/me`, `/workflows`, `/workflows/:id`, `/runs`, `/runs/:id`, `/runs/:id/tasks/:taskKey/complete`, `/datasets`, `/datasets/:id/rows`, with `Authorization: Bearer ak_...`. A key (`/admin/integrations`) acts as the admin who made it, with scope `read` or `read` + `write`, and stops with that account. Approvals are not in the API: a decision belongs to a person. Incoming trigger: `POST /api/v1/hooks/:token` with `{ title?, values? }`.
    - **Outgoing webhooks:** https to public hosts only, no redirects. `X-AlurKerja-Signature: sha256=<hex>` is HMAC-SHA256 of `<X-AlurKerja-Timestamp>.<body>`; at most 3 retries (1, 5, 30 minutes) outside the `WriteLock`. The body names the run, the task, and the actor, never field values.
    - Inbound *Run/Task via Email* is deferred.
15. **Built-in templates (Phase 6):** "Alur kerja baru" starts blank or from one of four templates (`templates.ts`): Onboarding Karyawan Baru, Onboarding Klien Baru, SOP Umum, Audit Internal. A template makes an ordinary draft, not linked to it afterwards, with role slots without a default assignee. Its approvals name the person who creates the workflow until someone changes them, because an approval needs an approver.
16. **Telegram notifications (Phase 6):**
    - An admin sets up one bot for the organization with its token from @BotFather (`/admin/integrations`, tab Telegram). The token is checked with Telegram, stored encrypted, and never shown again. Another bot needs a disconnect first (409), which removes all linked chats; a new token of the same bot keeps them.
    - Each member, `guest` too, links an own chat from the notification bell: a one-time link opens the bot, and Start connects the chat. Private chats only. `/stop`, or `Putuskan` in the app, ends it.
    - A linked member gets everything the bell gets, with the same title and a link, no field values. Recipients are chosen by the bell's rules, so restricted tasks stay unnamed. Several notices due at once go out as one message.
    - Messages are sent by the `alarm` outside the `WriteLock`, with at most 3 retries (1, 5, 30 minutes). A failure shows on the admin's tab. A chat that blocked the bot is unlinked, and the member is told in the app. An account that is turned off gets nothing.
    - `POST /api/v1/telegram` takes Telegram's updates and checks a secret derived from `SETTINGS_KEY`. Only link codes and `/stop` reach the database.
17. **Optional Polish (Phase 6, not started):** Rollup analytics charts (zero full-table scans on read), BYO-key AI workflow generator (calling LLM outside `WriteLock`), Slack/Google Sheets connectors, PWA/Web Push.

## 5. Decisions (user, 2026-12-20)

1. **Project name and slug:** `AlurKerja`, Worker name `alurkerja`, Durable Object class `AlurkerjaDb` (exported in `src/durable-objects.ts`).
2. **Git location:** Branch `usecase/alurkerja` in the starter repository, worktree at `/Users/fadlee/Projects/websiap-starterkit-alurkerja` (not a separate repo).
3. **Deployment model:** Single-org (1 Worker = 1 organization), Cloudflare Free Plan friendly.
4. **UI language:** Indonesian (`id-ID`) only (`locale` left at default).
5. **Phase ordering:** **MCP is Phase 4**, immediately after Phase 3 (Files, Data Sets, Realtime Collaboration, Search, Reports, Activity Log), before Scheduling/Email/Webhooks (Phase 5).
6. **Layout:** `areas: 'combined'` in `src/project/config.ts` (one unified sidebar with `/app` + admin section). Confirmed by user on 2026-12-20.
7. **Starter plugins:** Disable `notes` and `home` in Phase 0 so AlurKerja owns `/` and `/app`. Confirmed by user on 2026-12-20.
8. **File storage:** Provision Cloudflare R2 bucket `FILES` starting in Phase 3 (Phases 0–2 run on SQLite only). Confirmed by user on 2026-12-20.
9. **Inbound email:** Defer *Run/Task via Email* (Cloudflare Email Routing) out of Phase 5. Confirmed by user on 2026-12-20.
10. **Guest MCP access:** `guest` accounts may not use MCP (`/app/mcp` hidden via `navVisible`; every `alurkerja.*` MCP tool denies `guest` in `server.ts`). Confirmed by user on 2026-12-20.
11. **`/app` landing page:** Starting in Phase 1, `/app` serves `Tugas Saya` (`My Work`) directly instead of a separate placeholder home page. Confirmed by user on 2026-12-20.
12. **Interactive spec companion:** Maintain [`spec-interactive.html`](spec-interactive.html) in sync with `SPEC.md` and `PLAN.md`. Confirmed by user on 2026-12-20.

## 6. Acceptance checks

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | `admin` can assign `builder`/`user`/`guest` roles and groups; last active admin cannot be demoted; `updateUser` role changes sync `ak_memberships` and invalidate cache; `roleLabel`/`navVisible` reflect `orgRole` and hide `/app/mcp` from `guest`. |
| TC-02 | Private folders/workflows/pages return `404` to other non-admin users; `guest` cannot view org library/workflows or start runs and only sees explicitly assigned runs/tasks (`ak_task_assignees`); deleting non-empty folders and folder parent cycles are rejected. |
| TC-03 | Publishing a workflow creates an immutable version (rejecting empty workflows and duplicate/invalid field keys); editing draft afterwards does not mutate active runs. |
| TC-04 | Stop Task blocks completing any task below it until the Stop Task is completed; missing required fields block completion; reopening a completed task sets a completed run back to `active`. |
| TC-05 | Dynamic due dates calculate accurately from run start, prior task completion, and date fields using `alurkerja.timezone` (with weekend skip). |
| TC-06 | Conditional logic AST (`AND`/`OR`) hides/shows target widgets and tasks; hidden required fields and hidden Stop Tasks do not block completion. |
| TC-07 | Sequential and parallel approvals enforce authorized approvers, record append-only audit rows, require a rejection reason, and reject blocks progression / reopens run. Nothing of a `restricted` task reaches a caller who may not see it, in any run answer, list, report, CSV, comment, notification, live event, or file; a save by that caller leaves its values unchanged. |
| TC-08 | Pure-TS TipTap JSON sanitizer rejects disallowed HTML/nodes/marks and preserves allowed formatting + revisions. |
| TC-09 | R2 file upload validates size/MIME, denies unauthorized download (`404`), and cleans up leftovers on `userDeleted`. |
| TC-10 | Data Set CSV/TSV import validates columns and serves lookup options for Dropdown form fields. |
| TC-11 | Reports `ListSpec` filters/sorts runs (including assignee filter via `ak_task_assignees`), saves/loads Saved Views, and exports CSV matching the active filter. |
| TC-12 | Realtime WebSocket broadcast notifies connected tabs on comment/task updates without writing in WS hooks. |
| TC-13 | MCP `read` grant lists only read tools and rejects write tools; `write` grant runs within user's permissions; `guest` is rejected by every `alurkerja.*` MCP tool. |
| TC-14 | Single `alarm` hook processes scheduled runs, retries webhooks (max 3x, HMAC-signed, outside `WriteLock`), drains `mail` outbox, and schedules against `nextMailDue`. |
| TC-15 | Public run link (`access = 'public'`) starts a run from an anonymous request with valid token, rejects invalid/revoked tokens, and enforces rate limit (`ak_rate_limits`). |
| TC-16 | Browser check: key flows (Tugas Saya at `/app`, Library, Builder, Run, Reports, Data Sets) work at desktop width and at 360 px. |
| TC-17 | Every built-in template is accepted as a draft, publishes, and runs to completion for the first and the last answer of its dropdowns; no task of it is unreachable, and its rules, due dates, and snippets only name tasks and fields it has. |
| TC-18 | Telegram: an admin sets up the bot (a refused token keeps nothing); a code links one private chat once, and an expired code, a group, or a call without the secret does not; reminders reach linked members only; a failure is retried at most 3 times; a chat that blocked the bot is unlinked. |
| TC-19 | Deleting an account that made anything for the organization is refused in plain Indonesian and changes no row; an account without work goes with its personal rows only. A 0.1.0 database, a 0.1.0 backup, and a 0.1.1 database keep every row in the upgrade. |
| TC-20 | A replaced upload leaves R2 after the new one is stored, stays while a run, version, page, comment, or recorded decision refers to it, and is not brought back by a page opened before. |
| TC-21 | Making somebody an admin on `/admin/org` asks for the acting admin's own password in the same cases as the starter (`auth.confirmAdminChanges`): refused without it or with a wrong one, five tries per session, never for other roles or while the setting is off; the session is checked again in the write; an account that waits for its first Google login is refused (409). |
| TC-22 | "Hapus" on a file asks first, empties the field of that run, and removes the stored file only when nothing else refers to it and it was uploaded to that run. On a finished task, a decided approval, or a run that is not active a file can be neither removed nor replaced (409), through the browser, the REST API, MCP, or a new upload; after reopening it can. A template's file cannot be deleted while a draft or version shows it. |

Plus: `bun run init-project --check`, `bun run check`, and `bun run test` pass.
