# AlurKerja: requirements and design

Status: draft (2026-12-20).

AlurKerja is a single-organization SOP, dynamic workflow, approval, and checklist platform built on `websiap-starterkit` for Cloudflare Workers (Free Plan) with one SQLite-backed Durable Object (`AlurkerjaDb`). It helps teams turn static procedures into tracked, repeatable workflow runs with conditional logic, approvals, versioned SOP pages, structured Data Sets, reports, MCP AI integration, schedules, and webhooks. Behaviour follows Process Street (behaviour only; never its code, text, or images).

Companions: [`spec-interactive.html`](spec-interactive.html) (optional overview) and [`prototypes/`](prototypes/index.html) (screens). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md).

## 1. Scope

In scope (phased; see `PLAN.md`):

- **UI language:** Indonesian (`id-ID`) for all user-facing text and API error messages; English for code, docs, and MCP tool descriptions.
- **Organization foundation:** `admin` / `builder` / `user` / `guest` roles, groups, timezone & date format settings, branding (`brand` plugin).
- **Library & Folders:** hierarchical folders in Organization Library and Private Library.
- **Workflow Builder & Runs:** 8 content widgets (`text`, `image`, `file`, `video`, `page`, `send_email`, `subtasks`, `embed`), 13 form fields (`short_text`, `long_text`, `email`, `website`, `file_upload`, `date`, `numbers`, `dropdown`, `multi_choice`, `user`, `table`, `snippet`, `hidden`), `draft`/`published` versioning with diff, active runs pinned to their start version, Stop Tasks, Role Assignments, Dynamic Due Dates (with business days), My Work.
- **Conditional Logic & Approvals:** pure JSON AST rule engine (`IF/AND/OR -> show/hide` fields or tasks, zero `eval`), task permissions, single/sequential/parallel approvals with audit trail.
- **Pages (SOP Docs):** standalone versioned rich-text documents (TipTap JSON, allowlist validated), review cycles, embeddable via `page` widget.
- **Files (R2), Data Sets, Realtime Collaboration & Reports:** private R2 uploads, structured Data Sets with CSV/TSV import/export & Dropdown lookup, comments + in-app notifications via WebSocket Hibernation, global search (`⌘+K`), Reports Table + Saved Views + CSV export, append-only Activity Log.
- **MCP (Phase 4, right after Phase 3):** expose read/write tools via the starter's `mcp` plugin for SOPs, workflows, Data Sets, runs, tasks, and approvals.
- **Scheduling, Public Forms, Email & Automations (Phase 5):** single `ak_jobs` queue + DO `alarm` hook (also invoking `mail` plugin's `deliverDue`), recurring schedules, reminders/snooze, public run links/standalone forms, batched bulk run creation, outbound `Send Email` (SMTP), inbound *Run/Task via Email* (Cloudflare Email Routing), REST API (`/api/v1/*`) + API keys + incoming/outgoing HMAC webhooks.
- **Optional Polish (Phase 6):** starter templates (Onboarding, SOP, Audit), rollup analytics charts, BYO-key AI workflow generator, 2–3 native connectors (Slack/Telegram/Google Sheets), PWA & Web Push.

Out of scope unless the user asks:

- **Code Tasks (arbitrary JavaScript execution):** blocked by Cloudflare Workers (`eval`/`new Function` disallowed; WASM sandboxes exceed Free Plan CPU/bundle budgets).
- **Multi-tenant SaaS:** billing, subscriptions, per-tenant DO sharding, custom domains per tenant.
- **Enterprise SAML SSO / SCIM / compliance certifications (HIPAA, SOC 2):** use Cloudflare Access (Zero Trust) in front of the Worker if SSO is required.
- **5,000+ native third-party connectors:** use outgoing webhooks to n8n/Zapier/Make/Flowkit instead.
- **Heavy server-side PDF/DOCX rendering or parsing:** use browser print-to-PDF or client-side text extraction.

### Where we deliberately differ from Process Street

- Single-org self-hosted deployment on Cloudflare Free Plan (no seat billing or trial limits).
- Built-in **MCP server** (Phase 4) lets AI agents act directly with the approving user's permissions.
- Conditional logic runs deterministically from a JSON AST on both client and server (no Code Tasks).
- Outgoing email uses the admin's SMTP server (`mail` plugin, port 465/587); inbound email uses Cloudflare Email Routing.

### Reuse from starter & sibling branches

- **From `main`:** `auth` (+ Google login), `settings` (+ AES-GCM secrets), `backup` (+ `WriteLock`, `rowlessTables`), `brand` (logo/PWA), `mail` (SMTP outbox), `mcp` (OAuth + manual Bearer + `tools.ts`), `src/server/list.ts` (`ListSpec`), `src/ui/` (`DataTable`, `LineEditor`, `Combobox`, `NumberInput`, `PasteImport`, `CopyTsv`, `DetailDrawer`, `FormPage`, `command/`).
- **Patterns to adapt (never import across branches):** `usecase/ruangtim` (TipTap JSON allowlist validation, R2 uploads + `userDeleted`, WebSocket Hibernation tag notifications, `alarm` job queue), `usecase/flowkit` (`steps(...)` outside lock, external connectors via `fetch()`), `usecase/hookline` (`serverApi` API keys + SHA-256 + scopes, HMAC outgoing webhooks + retries, audit log), `usecase/cms` (draft/published revisioning), `usecase/sapabot` (SQLite FTS5 search).

## 2. Roles and access

Access is enforced inside the Durable Object (`server.ts`). A record the user cannot view returns `404` so its existence never leaks.

The starter's `users.role` (`admin` / `member`) stays intact: `admin` maps to org `admin`; `member` maps to org `builder`, `user`, or `guest` stored in `ak_memberships` (default `user` when missing). `adminAccess` and `navVisible` narrow admin-only actions where needed.

| Role | Sees | Changes |
|---|---|---|
| `admin` | Everything in org + org settings, API keys, webhooks, activity log, backup. | Everything, including roles, groups, org settings, deleting templates/runs. |
| `builder` | Org library, own private library, assigned/permitted runs, Data Sets, Pages, Reports. | Create/edit/publish workflows, Pages, Data Sets, schedules; run workflows; complete permitted tasks. Cannot manage org settings/users/API keys. |
| `user` | Org published workflows, own private library, assigned/permitted runs, Pages, Data Sets (read or configured write), Reports of visible runs. | Run permitted workflows, complete assigned/permitted tasks, approve assigned gates, comment, create ad-hoc personal tasks. |
| `guest` | Only explicitly shared workflow runs or tasks (including share-link sessions). | Only complete/comment on tasks explicitly permitted to them. |

## 3. Data model (prefix `ak_`)

All timestamps are UTC milliseconds (`INTEGER`). JSON columns are validated strictly on write in `contract.ts` / `server.ts`.

### 3.1 Foundation (Phase 0)
- `ak_memberships`: `user_id` (PK, FK `users(id) ON DELETE CASCADE`), `org_role` (`admin`|`builder`|`user`|`guest`), `updated_at`.
- `ak_groups` & `ak_group_members`: named teams for collective role/task/permission assignments.

### 3.2 Library, Workflows & Runs (Phase 1–2)
- `ak_folders`: `id`, `parent_id`, `scope` (`org`|`private`), `owner_id`, `name`, `position`, `archived_at`.
- `ak_workflows`: `id`, `folder_id`, `scope`, `owner_id`, `title`, `emoji`, `description`, `published_version_id`, `draft_json`, `status` (`active`|`archived`), `created_at`, `updated_at`.
- `ak_workflow_versions`: immutable `id`, `workflow_id`, `version_no`, `schema_json` (tasks, widgets, form fields, role slots, due date rules, conditional AST, permissions), `published_by`, `published_at`.
- `ak_workflow_runs`: `id`, `workflow_id`, `version_id` (pinned), `title`, `status` (`active`|`completed`|`archived`), `started_by`, `due_at`, `completed_at`, `values_json`, `role_map_json`, `created_at`, `updated_at`.
- `ak_task_runs`: `id`, `run_id`, `task_key`, `position`, `title`, `kind` (`task`|`approval`), `is_stop`, `is_hidden` (computed from AST), `status` (`pending`|`completed`|`approved`|`rejected`), `due_at`, `snoozed_until`, `completed_by`, `completed_at`, `assignees_json`, `approval_json`.
- `ak_approvals`: append-only decision log (`id`, `task_run_id`, `run_id`, `step_order`, `actor_id`, `decision` (`approved`|`rejected`), `note`, `created_at`).
- `ak_standalone_tasks`: personal ad-hoc tasks in `My Work` (`id`, `owner_id`, `title`, `body_json`, `due_at`, `snoozed_until`, `status`, `created_at`, `completed_at`).

### 3.3 Pages, Files, Data Sets, Collaboration & Audit (Phase 2–3)
- `ak_pages` & `ak_page_revisions`: `id`, `folder_id`, `scope`, `owner_id`, `title`, `current_version_no`, `content_json` (TipTap JSON), `review_cycle_days`, `next_review_at`, `status` (`draft`|`published`|`archived`), `updated_at`.
- `ak_files`: metadata for R2 objects (`id`, `r2_key`, `owner_id`, `run_id`, `task_key`, `widget_key`, `filename`, `content_type`, `size_bytes`, `created_at`).
- `ak_data_sets` & `ak_data_set_rows`: `id`, `name`, `columns_json`, `created_by`, `updated_at`; rows hold `data_json` (up to ~10k rows per Data Set recommended on Free Plan) with FTS/indexed lookup helpers.
- `ak_comments`: `id`, `entity_type` (`run`|`task_run`|`page`), `entity_id`, `author_id`, `body`, `created_at`, `deleted_at`.
- `ak_notifications`: `id`, `user_id`, `kind`, `title`, `href`, `read_at`, `created_at`.
- `ak_saved_views`: `id`, `owner_id`, `scope` (`org`|`private`), `name`, `query_string`, `columns_json`.
- `ak_activity_log`: append-only audit trail (`id`, `actor_id`, `actor_label`, `action`, `entity_type`, `entity_id`, `summary`, `meta_json`, `created_at`).

### 3.4 Jobs, Public Links, API Keys & Webhooks (Phase 5)
- `ak_jobs`: single queue table for `alarm` (`id`, `kind`, `payload_json`, `run_at`, `attempts`, `max_attempts`, `status`, `last_error`, `created_at`).
- `ak_schedules`: recurring cron/interval definitions that enqueue `workflow_run` creation jobs.
- `ak_share_links`: hashed tokens for public `run_workflow` links / standalone forms and guest task links.
- `ak_api_keys`: `id`, `name`, `key_hash` (SHA-256), `prefix`, `scopes` (`read`|`write`), `created_by`, `revoked_at`, `last_used_at`.
- `ak_webhooks` & `ak_webhook_deliveries`: outbound endpoint URL, encrypted HMAC secret, event filter, retry status (`max 3` retries). Delivery log rows may be pruned after 30 days.

## 4. Features & key error messages (Indonesian)

1. **Roles & Groups (Phase 0):** Org admin manages `org_role` and groups. Last active admin cannot be demoted (`"Admin aktif terakhir tidak dapat diturunkan perannya."`).
2. **Library & Folders (Phase 1):** CRUD folders (`org`/`private`), move items, archive. Cannot delete non-empty folder without moving/archiving children (`"Folder masih berisi item. Pindahkan atau hapus isinya terlebih dahulu."`).
3. **Workflow Builder & Versioning (Phase 1–2):** Edit draft freely, auto-save draft, **Compare with published** diff, **Publish** creates immutable version. Invalid field key/duplicate key returns `"Kunci field duplikat atau tidak valid."`.
4. **Workflow Runner, Stop Task & Dynamic Due Dates (Phase 1):** Pin `version_id` at start. Completing a task below an incomplete Stop Task fails with `"Selesaikan tugas penghenti di atas terlebih dahulu."`. Missing required fields fails with `"Isi semua field wajib sebelum menyelesaikan tugas."`. Dynamic due dates compute relative to run start, prior task completion, or date form field, with optional weekend skipping.
5. **Conditional Logic AST (Phase 2):** Supports `AND`/`OR` groups over `is`, `is_not`, `contains`, `not_contains`, `is_empty`, `is_not_empty`, `gt`, `lt`, `in` to `show`/`hide` widgets or tasks. Hidden required fields are not required on completion.
6. **Approvals (Phase 2):** Supports `single`, `sequential`, and `parallel` approval steps. Unauthorized approver receives `404` or `"Anda tidak memiliki akses untuk menyetujui tugas ini."`. Rejecting records reason and optionally re-opens upstream task.
7. **Pages / SOP (Phase 2):** Rich-text TipTap JSON validated server-side. Saves revision snapshots; optional review cycle schedules reminder in Phase 5.
8. **File Upload via R2 (Phase 3):** Private R2 bucket `FILES`, max 25 MB default (configurable setting, capped at 95 MB). Unsupported/oversized files rejected with `"Ukuran atau jenis file tidak didukung."`. `backupNote` informs admins R2 files are outside `.sql` backups. `userDeleted` cleans up orphaned user-only R2 files.
9. **Data Sets (Phase 3):** Typed columns (`text`, `number`, `date`, `select`, `email`, `url`), CSV/TSV paste import & export, Dropdown lookup field referencing a Data Set column.
10. **Comments, Notifications & Realtime (Phase 3):** WebSocket Hibernation tagged `alurkerja` broadcasts short invalidation events (no DB writes in WS hooks). Global search via `⌘+K`.
11. **Reports & Saved Views (Phase 3):** `ListSpec` + `DataTable` with search, filters, column picker, saved views, CSV export.
12. **MCP (Phase 4):** `src/features/alurkerja/tools.ts` exposes scoped tools using starter's `mcp` plugin:
    - Read (`mcp:read`): `alurkerja.workflowList`, `alurkerja.workflowGet`, `alurkerja.pageSearch`, `alurkerja.pageGet`, `alurkerja.dataSetList`, `alurkerja.dataSetQuery`, `alurkerja.runList`, `alurkerja.runGet`, `alurkerja.myWork`.
    - Write (`mcp:write`): `alurkerja.runStart`, `alurkerja.taskComplete`, `alurkerja.taskUpdateFields`, `alurkerja.approvalDecide`, `alurkerja.commentAdd`, `alurkerja.taskCreate`.
    - Every tool resolves ownership/role via `user.id` inside `server.ts`. No tool may manage org settings, API keys, webhooks, or user roles.
13. **Schedules, Public Forms, Email & Automations (Phase 5):** Single `alarm` hook drains `ak_jobs` and calls `mail` plugin's `deliverDue(ctx)`. Public run links use `access = 'public'` + hashed token + rate limit. Outbound webhooks sign `X-AlurKerja-Signature` (HMAC-SHA256) and retry up to 3 times via `steps(...)` outside `WriteLock`. Inbound email via Cloudflare Email Routing creates a run or standalone task.
14. **Optional Polish (Phase 6):** Starter templates, rollup analytics charts (zero full-table scans on read), BYO-key AI workflow generator (calling LLM outside `WriteLock`), Slack/Telegram/Google Sheets connectors, PWA/Web Push.

## 5. Decisions (user, 2026-12-20)

1. **Project name and slug:** `AlurKerja`, Worker name `alurkerja`, Durable Object class `AlurkerjaDb` (exported in `src/durable-objects.ts`).
2. **Git location:** Branch `usecase/alurkerja` in the starter repository, worktree at `/Users/fadlee/Projects/websiap-starterkit-alurkerja` (not a separate repo).
3. **Deployment model:** Single-org (1 Worker = 1 organization), Cloudflare Free Plan friendly.
4. **UI language:** Indonesian (`id-ID`) only (`locale` left at default).
5. **Phase ordering:** **MCP is Phase 4**, immediately after Phase 3 (Files, Data Sets, Realtime Collaboration, Search, Reports, Activity Log), before Scheduling/Email/Webhooks (Phase 5).
6. **Layout:** Proposed `areas: 'combined'` in `src/project/config.ts` and disabling `notes` and `home` in Phase 0 *(to confirm on SPEC approval)*.

## Open questions

1. Confirm `areas: 'combined'` (one unified sidebar with `/app` + admin section) vs separate `/app` and `/admin`.
2. Confirm whether **R2 bucket `FILES`** will be provisioned before Phase 3 (Phase 0–2 run with SQLite only).
3. Confirm whether **Cloudflare Email Routing** is available for the target domain in Phase 5 (otherwise *Run via Email* can stay deferred).
4. Confirm whether the starter's `notes` and `home` plugins should be disabled in Phase 0 so AlurKerja owns `/` and `/app`.

## 6. Acceptance checks

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | `admin` can assign `builder`/`user`/`guest` roles and groups; last active admin cannot be demoted. |
| TC-02 | Private folders/workflows/pages return `404` to other non-admin users. |
| TC-03 | Publishing a workflow creates an immutable version; editing draft afterwards does not mutate active runs. |
| TC-04 | Stop Task blocks completing any task below it until the Stop Task is completed. |
| TC-05 | Dynamic due dates calculate accurately from run start, prior task completion, and date fields (with weekend skip). |
| TC-06 | Conditional logic AST (`AND`/`OR`) hides/shows target widgets and tasks; hidden required fields do not block completion. |
| TC-07 | Sequential and parallel approvals enforce authorized approvers, record append-only audit rows, and reject blocks progression. |
| TC-08 | TipTap JSON sanitizer rejects disallowed HTML/nodes/marks and preserves allowed formatting + revisions. |
| TC-09 | R2 file upload validates size/MIME, denies unauthorized download (`404`), and cleans up on `userDeleted`. |
| TC-10 | Data Set CSV/TSV import validates columns and serves lookup options for Dropdown form fields. |
| TC-11 | Reports `ListSpec` filters/sorts runs, saves/loads Saved Views, and exports CSV matching the active filter. |
| TC-12 | Realtime WebSocket broadcast notifies connected tabs on comment/task updates without writing in WS hooks. |
| TC-13 | MCP `read` grant lists only read tools and rejects write tools; `write` grant can start runs, update fields, complete tasks, and decide approvals only within the user's permissions. |
| TC-14 | Single `alarm` hook processes scheduled runs, retries webhooks (max 3x, HMAC-signed, outside `WriteLock`), and drains `mail` outbox. |
| TC-15 | Public run link (`access = 'public'`) starts a run from an anonymous request with valid token and rejects invalid/revoked tokens. |
| TC-16 | Browser check: key flows (Library, Builder, Run, My Work, Reports, Data Sets) work at desktop width and at 360 px. |

Plus: `bun run init-project --check`, `bun run check`, and `bun run test` pass.
