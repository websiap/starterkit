# AlurKerja: build plan

Status: Phase 5 complete; of Phase 6 (optional polish, picked item by item by the user) the built-in templates are done (`TC-17` passing), 2026-12-23. Requirements: [`SPEC.md`](SPEC.md); interactive summary: [`spec-interactive.html`](spec-interactive.html); screens: [`prototypes/`](prototypes/index.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Work on branch `usecase/alurkerja` (worktree `/Users/fadlee/Projects/websiap-starterkit-alurkerja`); take starter updates with `bun run sync-main`.
- Primary plugin: `src/features/alurkerja/`. `Db` methods start with `alurkerja`, migrations with `alurkerja_`, tables with `ak_`. Access is resolved in the Durable Object.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`. External `fetch()` runs only in `steps(...)` or `alarm` with `ctx.write(...)` per DB transition.
- Keep Worker bundle well under 3 MB gzipped: TipTap runs only in the browser bundle; server-side TipTap JSON validation is pure TypeScript with zero TipTap/ProseMirror imports.
- Each step ends with `bun run check`, `bun run test`, and a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- A step that needs a starter change (a filter, a slot) is marked "needs main first": it is made on `main`, then synced.
- Rewrite `HANDOFF.md` at the end of every session.

## Phases

### 0. Project setup & org foundation

- [x] Branch `usecase/alurkerja` created at `../websiap-starterkit-alurkerja` and named via `bun run init-project alurkerja --app-name "AlurKerja"`.
- [x] SPEC approved by the user (`areas: 'combined'`, disable `notes`/`home`, R2 `FILES` in Phase 3, defer Email Routing, deny MCP for `guest`, `/app` as `Tugas Saya` in Phase 1).
- [ ] Prototypes for the main screens (`Tugas Saya`, `Pustaka`, `Editor`, `Eksekusi`, `Laporan`) reviewed by the user (optional before Phase 1).
- [x] Configure `src/project/config.ts` (disable `notes`/`home`, `areas: 'combined'`), `settings.ts` (org timezone, date format).
- [x] Migration `alurkerja_0001_org`: `ak_memberships` (`admin`/`builder`/`user`/`guest`), `ak_groups`, `ak_group_members` + admin UI (`/admin/org`) and `/`, `/app`, `/admin` replacements.
- [x] Pre-Phase 1 hardening: DO in-memory membership cache (`WeakMap<SqlStorage, ...>`), `afterWrite` role sync with starter `/admin/users`, and `client.ts` `session` / `roleLabel` / `navVisible` (hiding `/app/mcp` from `guest`) / `logout` hooks.

Exit: org roles, groups, role labels, guest MCP hiding, and cache sync work cleanly inside the combined shell. Tests: `TC-01` (passing).

### 1. MVP core: Library, Workflow Builder v1, Runs & Tugas Saya (`/app`)

Plugin: `src/features/alurkerja/`. Detailed contract: [`phases/F1-mvp-core.md`](phases/F1-mvp-core.md).

- [x] Migration `alurkerja_0002_workflows`: `ak_folders`, `ak_workflows`, `ak_workflow_versions`, `ak_workflow_runs`, `ak_task_runs`, `ak_task_assignees`, `ak_standalone_tasks`.
- [x] Library & Folder CRUD (`org` / `private` ownership, non-empty folder guard, cycle prevention, `guest` isolation in `server.ts`).
- [x] Workflow Builder v1 (`schemaVersion: 1`): reorder tasks, 5 initial content widgets (`text` TipTap JSON pure-TS allowlist, `image`, `video`, `subtasks`, `embed` allowlist) + 10 core form fields (`short_text`, `long_text`, `email`, `website`, `date`, `numbers`, `dropdown`, `multi_choice`, `user`, `hidden`), role slots, dynamic due date rules.
- [x] Draft auto-save & Publish (immutable `ak_workflow_versions` snapshot, duplicate/invalid key validation, empty-workflow guard).
- [x] Workflow Runner: pinned `version_id`, form validation, **Stop Task** enforcement, reopen task handling, Role Assignment mapping (`ak_task_assignees`), **Dynamic Due Dates** (+ business days skip in `alurkerja.timezone`).
- [x] Replace `/app` with `Tugas Saya` (`My Work` v1): assigned task runs (via `ak_task_assignees`) + ad-hoc personal tasks, filter workflow, group by due date in `alurkerja.timezone`.

Exit: team can build SOP workflows, publish versions, run checklists with Stop Tasks & dynamic due dates, and complete tasks in `Tugas Saya` (`/app`). Tests: `TC-02`, `TC-03`, `TC-04`, `TC-05` (passing).

### 2. Conditional logic, Approvals & Pages (SOP docs)

Plugin: `src/features/alurkerja/`. Detailed contract: [`phases/F2-logic-approvals-pages.md`](phases/F2-logic-approvals-pages.md).

- [x] Conditional Logic JSON AST engine (pure TS, shared client preview + server validation, zero `eval`) + visual rule editor tab (`Logika`).
- [x] **Compare with published** diff view before Publish (using immutable task/widget keys from `schemaVersion: 1`).
- [x] Additional blocks: `table` form field (reuse `LineEditor` UX) and `snippet` display widget (`{{field}}` interpolation).
- [x] Task permissions enforcement (`server.ts` / `runs.ts`).
- [x] Approvals (`single`, `sequential`, `parallel`) with append-only `ak_approvals` log, mandatory rejection reason, and reopen upstream task / run `active` handling.
- [x] Pages (SOP docs): `ak_pages` & `ak_page_revisions` (pure-TS TipTap JSON allowlist, review cycle metadata) + `page` widget linking a Page into a task.

Exit: branching SOPs, multi-stage approvals, and versioned SOP Pages work end-to-end. Tests: `TC-06`, `TC-07`, `TC-08` (passing).

### 3. Files (R2), Data Sets, Collaboration & Reports

Plugin: `src/features/alurkerja/`. Detailed contract: [`phases/F3-files-datasets-collab-reports.md`](phases/F3-files-datasets-collab-reports.md).

- [x] R2 bucket `FILES` setup + `upload` routes for `file` widget & `file_upload` field + authorized download + `backupNote` + `userDeleted` cleanup.
- [x] Data Sets (`ak_data_sets`, `ak_data_set_rows`): column editor, CSV/TSV import/export (`PasteImport` / `CopyTsv`), Dropdown lookup binding.
- [x] Comments (`ak_comments`), in-app notifications (`ak_notifications`), realtime WebSocket Hibernation (`tag: 'alurkerja'`, `afterWrite` broadcast only).
- [x] Global search (`⌘+K`) fed via `client.ts` `commands` / `search`.
- [x] Reports table (`ListSpec` + `DataTable` on indexed run columns + `ak_task_assignees` filter + custom `values_json` display columns), Saved Views (`ak_saved_views`), CSV export.
- [x] Append-only Activity Log (`ak_activity_log`) + admin view.

Exit: full operational suite with files, Data Sets, live comments, search, saved reports, and audit trail. Tests: `TC-09`, `TC-10`, `TC-11`, `TC-12` (passing).

### 4. MCP (AI Agent integration)

Plugin: `src/features/alurkerja/tools.ts` (reuses starter `mcp` plugin; starter `/app/mcp` handles connection UI, hidden from `guest` via `navVisible`).

- [x] Export Indonesian `consent: ToolConsent` sentences (`read`, `write`) for OAuth consent page.
- [x] Register read tools (`workflowList`, `workflowGet`, `pageSearch`, `pageGet`, `dataSetList`, `dataSetQuery`, `runList`, `runGet`, `myWork`) under `mcp:read`.
- [x] Register write tools (`runStart`, `taskComplete`, `taskUpdateFields`, `approvalDecide`, `commentAdd`, `taskCreate`) under `mcp:write`.
- [x] Enforce `orgRole` ownership/isolation in `server.ts`, explicitly denying `guest` on every `alurkerja.*` tool, and verify against `tests/tools.test.ts` patterns.

Exit: Claude/ChatGPT/Gemini/coding agents can inspect SOPs, query Data Sets, start runs, update/complete tasks, and record approvals as the approving user (`admin`/`builder`/`user`; never `guest`). Tests: `TC-13` (passing).

### 5. Scheduling, Public Forms, Outbound Email & Automations

Plugin: `src/features/alurkerja/`.

- [x] Single job queue (`ak_jobs`) + single DO `alarm` hook (invoking `deliverDue(ctx)` from `mail` plugin and scheduling `min(nextAkJobDue, nextMailDue(sql))`).
- [x] Scheduled Workflows (`ak_schedules`), due-date reminders, and snooze.
- [x] Public Run Link / Standalone Form (`access = 'public'`, hashed token in `ak_share_links`, rate limit via `ak_rate_limits` in `rowlessTables`) + batched *Run Multiple* via `ak_jobs`.
- [x] Outbound `Send Email` widget (variable interpolation → `enqueueMail` in `mail` plugin, SMTP 465/587).
- [x] REST API `/api/v1/*` (`serverApi`), API keys (`ak_api_keys`, SHA-256 + `read`/`write` scopes), incoming webhook triggers, outgoing HMAC webhooks (`ak_webhooks`, `ak_webhook_deliveries` pruned after 30 days, max 3 retries from the `alarm`).

Exit: recurring runs, public forms, email triggers/actions, REST API, and webhooks run reliably under Free Plan limits. Tests: `TC-14`, `TC-15` (passing, `phase5.test.ts`).

### 6. Optional polish & value-add

- [x] Built-in starter templates (New Hire Onboarding, Client Onboarding, General SOP, Internal Audit). Tests: `TC-17` (passing, `templates.test.ts`).
- [ ] Analytics tab in Reports backed by rollup counters (no full-table scan on read).
- [ ] BYO-key AI workflow generator (encrypted setting, `steps(...)` call outside lock).
- [x] Telegram notifications: one bot, own chat per member, sent by the alarm (`alurkerja_0006_telegram`). Tests: `TC-18` (passing, `telegram.test.ts`).
- [ ] More native connectors, when needed (Slack notification, Google Sheets append row).
- [ ] Mobile UX & optional Web Push (`mobileNav`).

Exit: polished product exceeding baseline Process Street needs on Cloudflare Free Plan. Tests: `TC-16`.

### Last. Release

- [x] Add `src/project/installer.json` (`title`, Indonesian `description`) and verify installer ZIP metadata (`RELEASE_USECASE=alurkerja RELEASE_VERSION=<version> bun scripts/release.ts`).
- [x] Tag a release only when the user asks (`websiap-release` skill: `alurkerja/v<version>`).

## Later

- Inbound *Run/Task via Email* via Cloudflare Email Routing (deferred by user on 2026-12-20).
- Arbitrary JS Code Tasks (excluded on Cloudflare Workers Free Plan).
- Multi-tenant SaaS billing/sharding.
- Enterprise SAML SSO / SCIM (use Cloudflare Access if needed).

## Progress log

- 2026-12-20: created branch `usecase/alurkerja` in worktree `../websiap-starterkit-alurkerja`, ran `init-project alurkerja --app-name "AlurKerja"`, drafted `AGENTS.project.md`, `SPEC.md`, `PLAN.md`, and `HANDOFF.md` with MCP placed at Phase 4 right after Phase 3 (user).
- 2026-12-20: built clickable prototypes for all main screens in `docs/alurkerja/prototypes/` (awaiting user review).
- 2026-12-20: SPEC approved by user (`areas: 'combined'`, disable `notes`/`home`, R2 `FILES` in Phase 3, defer Email Routing) and Phase 0 implemented (`src/features/alurkerja/`, migration `alurkerja_0001_org`, `/`, `/app`, `/admin`, `/admin/org`, `TC-01` passing) (user).
- 2026-12-20: refined `SPEC.md`, `PLAN.md`, `spec-interactive.html`, wrote `phases/F1-mvp-core.md`, and hardened Phase 0 (DO membership cache, `afterWrite` role sync, `client.ts` `session`/`roleLabel`/`navVisible`/`logout` hiding `/app/mcp` from `guest`) (`cdfcaf02d2`).
- 2026-12-20: completed Phase 1 (`alurkerja_0002_workflows`, pure-TS TipTap JSON validator, timezone dynamic due dates, Library/Folder CRUD, Workflow Builder v1, Draft→Publish, Runner + Stop Task + Reopen + `ak_task_assignees`, `/app` = `Tugas Saya`; `TC-02`–`TC-05` passing, Worker 291 KB gzipped, desktop 1280px & mobile 360px verified) (`b16d867596`).
- 2026-12-20: completed Phase 2 (`alurkerja_0003_phase2`, pure-TS Conditional Logic JSON AST + visual `Logika` tab, Compare with published diff, `table` field via `LineEditor`, `snippet` widget, `page` widget, task permissions, `single`/`sequential`/`parallel` approvals with append-only `ak_approvals`, and versioned SOP Pages `/app/pages`; `TC-06`–`TC-08` passing, Worker 299 KB gzipped, desktop 1280px & mobile 360px verified).
- 2026-12-21: completed Phase 3 (`alurkerja_0004_phase3`, private R2 `FILES` uploads/downloads/`backupNote`/`userDeleted`, Data Sets with `PasteImport`/`CopyTsv` & DO-cached Dropdown lookup, Comments + Notifications + WebSocket Hibernation `tag: 'alurkerja'` + `NotificationBell`, Global Search `⌘+K`, Reports `ListSpec` + `DataTable` + Saved Views + CSV export, append-only Activity Log `/admin/activity`; `TC-09`–`TC-12` passing, Worker 319 KB gzipped, desktop 1280px & mobile 360px verified).
- 2026-12-23: completed Phase 4 (`tools.ts`: 9 read and 6 write tools over the existing RPC methods; every tool passes `checkMcpAccess` in `server.ts`, which refuses `guest`; run output is built from the caller's visible tasks only, so fields, values, and decisions of tasks restricted to others are left out; `runList` uses the Reports query for paging; `TC-13` passing in `tools.test.ts`, also over the real `/mcp` endpoint; no migration and no screen change; Worker 327 KB gzipped).
- 2026-12-23: closed the leak of restricted tasks before Phase 5 (`access.ts`: one place for task permissions; `buildRunDetail` leaves out everything of a task the caller may not see; reports, CSV, report fields, run lists, My Work, task comments and notifications, live events, and files follow the same rule; `evaluateRunLogic` keeps targets of unsent rules as the server decided; `TC-07` extended in `restricted.test.ts`). Also fixed: the run list, reports, and CSV export failed on more than 100 runs (a query takes at most 100 parameters). Browser check at 1280 and 360 px as a restricted user.
- 2026-12-23: grouped the sidebar (Pekerjaan, SOP & Referensi, Integrasi; for admins Organisasi, Sistem) (user). Checked as admin, `user`, and `guest`, and at 360 px as admin.
- 2026-12-23: restricted tasks are left out of workflow templates and their files too, for members who may not edit the workflow; role slots stay (user).
- 2026-12-23: completed Phase 5 (`alurkerja_0005_phase5`; one alarm for schedules, reminders, bulk starts, webhooks, and the `mail` outbox; snooze; `/f/:token` for public forms and shared tasks; incoming triggers; `Send Email` widget; `/api/v1` with keys; signed webhooks; pages `/app/automations` and `/admin/integrations`, `Jalankan banyak` in the library; `alurkerja.timezone` is now a public setting; `TC-14` and `TC-15` passing, Worker 355 KB gzipped, checked in a browser at 1280 and 360 px).
- 2026-12-23: Phase 6, built-in templates only (user): `templates.ts` and the picker in "Alur kerja baru"; no migration, no route. `TC-17` passing, checked in a browser at 1280 and 360 px.
- 2026-12-24: Phase 6, Telegram notifications (user). Defaults chosen without asking: a linked member gets every notice of the bell, guests may link too, one bot per organization. The alarm now sends at most 25 webhooks and 15 Telegram messages per run, because the Free Plan allows 50 outside requests. `TC-18` passing; checked in a browser at 1280 and 360 px against a local stand-in for Telegram, not with a real bot.
- 2026-12-24: release `0.1.0` before the rest of Phase 6 (user). Added `src/project/installer.json`, tagged `alurkerja/v0.1.0`.
- 2026-12-30: four faults fixed for 0.1.1 (user). An account with work of the organization cannot be deleted (trigger in `alurkerja_0007_keep_work`, `TC-19` in `accounts.test.ts`); a replaced upload leaves R2 when nothing refers to it (`TC-20` in `files.test.ts`); plain Indonesian on all screens and errors, with new names for the roles; the builder moved to `/app/library/:id` so the sidebar marks Pustaka (`client.test.ts`). Checked in a browser at 1280 and 360 px as admin.
- 2026-12-30: release `0.1.1`, tagged `alurkerja/v0.1.1` on `f1e3b61c4f` (user); the release workflow passed and put the package in the installer's bucket.
- 2026-12-30: merged the starter after pull request #42. Making somebody an admin on `/admin/org` now asks for the acting admin's own password like the starter, and is refused for an account that waits for its first Google login (user; `TC-21` in `alurkerja.test.ts`, checked in a browser at 1280 and 360 px).
- 2026-12-30: prepared `0.1.2` (user), not tagged: release notes, and an upgrade test from 0.1.1 in `accounts.test.ts` (`TC-19`). The only new migration is the starter's `mcp_0004_token_names`. Checked in a browser at 1280 and 390 px on a copy of old local data: the password dialog, the Google-waiting refusal, Koneksi MCP with a manual token, search with a filter in the three tables, and the limit in Profil.
- 2026-12-30: "Hapus" on an uploaded file fixed for `0.1.2` (user; `TC-22` in `files.test.ts`): it asks first, keeps a file that is used elsewhere, and is refused on finished work. No migration. Dialog checked in a browser at 1280 and 390 px.
- 2026-12-30: release `0.1.2`, tagged `alurkerja/v0.1.2` on `7c9c9fcd9e` (user); the release workflow passed and put the package in the installer's bucket.
