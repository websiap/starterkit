# AlurKerja: build plan

Status: Phase 0 complete except prototype review sign-off (ready for Phase 1, 2026-12-20). Requirements: [`SPEC.md`](SPEC.md); screens: [`prototypes/`](prototypes/index.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Work on branch `usecase/alurkerja` (worktree `/Users/fadlee/Projects/websiap-starterkit-alurkerja`); take starter updates with `bun run sync-main`.
- Primary plugin: `src/features/alurkerja/`. `Db` methods start with `alurkerja`, migrations with `alurkerja_`, tables with `ak_`. Access is resolved in the Durable Object.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`. External `fetch()` runs only in `steps(...)` or `alarm` with `ctx.write(...)` per DB transition.
- Each step ends with `bun run check`, `bun run test`, and a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- A step that needs a starter change (a filter, a slot) is marked "needs main first": it is made on `main`, then synced.
- Rewrite `HANDOFF.md` at the end of every session.

## Phases

### 0. Project setup & org foundation

- [x] Branch `usecase/alurkerja` created at `../websiap-starterkit-alurkerja` and named via `bun run init-project alurkerja --app-name "AlurKerja"`.
- [x] SPEC approved by the user (all 4 Open questions resolved: `areas: 'combined'`, disable `notes`/`home`, R2 `FILES` in Phase 3, defer Email Routing).
- [ ] Prototypes for the main screens (`My Work`, `Library`, `Builder`, `Runner`, `Reports`) reviewed by the user.
- [x] Configure `src/project/config.ts` (disable `notes`/`home`, `areas: 'combined'`), `settings.ts` (org timezone, date format).
- [x] Migration `alurkerja_0001_org`: `ak_memberships` (`admin`/`builder`/`user`/`guest`), `ak_groups`, `ak_group_members` + admin UI (`/admin/org`) and `/`, `/app`, `/admin` replacements.

Exit: org roles and groups work cleanly inside the combined shell. Tests: `TC-01` (passing).

### 1. MVP core: Library, Workflow Builder v1, Runs & My Work

Plugin: `src/features/alurkerja/`.

- [ ] Migration `alurkerja_0002_workflows`: `ak_folders`, `ak_workflows`, `ak_workflow_versions`, `ak_workflow_runs`, `ak_task_runs`, `ak_standalone_tasks`.
- [ ] Library & Folder CRUD (`org` / `private` ownership enforced in `server.ts`).
- [ ] Workflow Builder v1: reorder tasks, 6 initial content widgets (`text` TipTap JSON allowlist, `image`/`video` URL, `subtasks`, `embed` allowlist) + 10 core form fields (`short_text`, `long_text`, `email`, `website`, `date`, `numbers`, `dropdown`, `multi_choice`, `user`, `hidden`).
- [ ] Draft auto-save & Publish (immutable `ak_workflow_versions` snapshot).
- [ ] Workflow Runner: pinned `version_id`, form validation, **Stop Task** enforcement, Role Assignment mapping, **Dynamic Due Dates** (+ business days skip).
- [ ] `My Work` v1: assigned task runs + ad-hoc personal tasks, filter workflow, group by due date.

Exit: team can build SOP workflows, publish versions, run checklists with Stop Tasks & dynamic due dates, and complete tasks in `My Work`. Tests: `TC-02`, `TC-03`, `TC-04`, `TC-05`.

### 2. Conditional logic, Approvals & Pages (SOP docs)

Plugin: `src/features/alurkerja/`.

- [ ] Conditional Logic JSON AST engine (pure TS, shared client preview + server validation, zero `eval`) + visual rule editor tab (`LOGIC`).
- [ ] **Compare with published** diff view before Publish.
- [ ] Advanced form fields: `table` (reuse `LineEditor` UX) and `snippet` (`{{field}}` template).
- [ ] Task permissions enforcement (`server.ts`).
- [ ] Approvals (`single`, `sequential`, `parallel`) with append-only `ak_approvals` log, notes, and reject handling.
- [ ] Pages (SOP docs): `ak_pages` & `ak_page_revisions` (TipTap JSON allowlist, review cycle metadata) + `page` widget linking a Page into a task.

Exit: branching SOPs, multi-stage approvals, and versioned SOP Pages work end-to-end. Tests: `TC-06`, `TC-07`, `TC-08`.

### 3. Files (R2), Data Sets, Collaboration & Reports

Plugin: `src/features/alurkerja/`.

- [ ] R2 bucket `FILES` setup + `upload` routes for `file` widget & `file_upload` field + authorized download + `backupNote` + `userDeleted` cleanup.
- [ ] Data Sets (`ak_data_sets`, `ak_data_set_rows`): column editor, CSV/TSV import/export (`PasteImport` / `CopyTsv`), Dropdown lookup binding.
- [ ] Comments (`ak_comments`), in-app notifications (`ak_notifications`), realtime WebSocket Hibernation (`tag: 'alurkerja'`, `afterWrite` broadcast only).
- [ ] Global search (`⌘+K`) fed via `client.ts` `commands` / `search`.
- [ ] Reports table (`ListSpec` + `DataTable`), Saved Views (`ak_saved_views`), CSV export.
- [ ] Append-only Activity Log (`ak_activity_log`) + admin view.

Exit: full operational suite with files, Data Sets, live comments, search, saved reports, and audit trail. Tests: `TC-09`, `TC-10`, `TC-11`, `TC-12`.

### 4. MCP (AI Agent integration)

Plugin: `src/features/alurkerja/tools.ts` (reuses starter `mcp` plugin).

- [ ] Register read tools (`workflowList`, `workflowGet`, `pageSearch`, `pageGet`, `dataSetList`, `dataSetQuery`, `runList`, `runGet`, `myWork`) under `mcp:read`.
- [ ] Register write tools (`runStart`, `taskComplete`, `taskUpdateFields`, `approvalDecide`, `commentAdd`, `taskCreate`) under `mcp:write`.
- [ ] Verify permission/ownership isolation, `adminAccess` boundaries, and output schemas against `tests/tools.test.ts` patterns.

Exit: Claude/ChatGPT/Gemini/coding agents can inspect SOPs, query Data Sets, start runs, update/complete tasks, and record approvals as the approving user. Tests: `TC-13`.

### 5. Scheduling, Public Forms, Outbound Email & Automations

Plugin: `src/features/alurkerja/`.

- [ ] Single job queue (`ak_jobs`) + single DO `alarm` hook (also invoking `deliverDue(ctx)` from `mail` plugin).
- [ ] Scheduled Workflows (`ak_schedules`), due-date reminders, and snooze.
- [ ] Public Run Link / Standalone Form (`access = 'public'`, hashed token in `ak_share_links`, rate limit) + batched *Run Multiple* via `ak_jobs`.
- [ ] Outbound `Send Email` widget (variable interpolation → `enqueueMail` in `mail` plugin, SMTP 465/587).
- [ ] REST API `/api/v1/*` (`serverApi`), API keys (`ak_api_keys`, SHA-256 + `read`/`write` scopes), incoming webhook triggers, outgoing HMAC webhooks (`ak_webhooks`, `ak_webhook_deliveries`, max 3 retries via `steps(...)`).

Exit: recurring runs, public forms, email triggers/actions, REST API, and webhooks run reliably under Free Plan limits. Tests: `TC-14`, `TC-15`.

### 6. Optional polish & value-add

- [ ] Built-in starter templates (New Hire Onboarding, Client Onboarding, General SOP, Internal Audit).
- [ ] Analytics tab in Reports backed by rollup counters (no full-table scan on read).
- [ ] BYO-key AI workflow generator (encrypted setting, `steps(...)` call outside lock).
- [ ] 2–3 priority native connectors (Slack/Telegram notification, Google Sheets append row).
- [ ] Mobile UX & optional Web Push (`mobileNav`).

Exit: polished product exceeding baseline Process Street needs on Cloudflare Free Plan. Tests: `TC-16`.

### Last. Release

- [ ] Tag a release only when the user asks (`websiap-release` skill: `alurkerja/v<version>`).

## Later

- Inbound *Run/Task via Email* via Cloudflare Email Routing (deferred by user on 2026-12-20).
- Arbitrary JS Code Tasks (excluded on Cloudflare Workers Free Plan).
- Multi-tenant SaaS billing/sharding.
- Enterprise SAML SSO / SCIM (use Cloudflare Access if needed).

## Progress log

- 2026-12-20: created branch `usecase/alurkerja` in worktree `../websiap-starterkit-alurkerja`, ran `init-project alurkerja --app-name "AlurKerja"`, drafted `AGENTS.project.md`, `SPEC.md`, `PLAN.md`, and `HANDOFF.md` with MCP placed at Phase 4 right after Phase 3 (user).
- 2026-12-20: built clickable prototypes for all main screens in `docs/alurkerja/prototypes/` (awaiting user review).
- 2026-12-20: SPEC approved by user (`areas: 'combined'`, disable `notes`/`home`, R2 `FILES` in Phase 3, defer Email Routing) and Phase 0 implemented (`src/features/alurkerja/`, migration `alurkerja_0001_org`, `/`, `/app`, `/admin`, `/admin/org`, `TC-01` passing) (user).
