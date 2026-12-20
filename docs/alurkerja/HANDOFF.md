# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-20)

- Repository and branch: `usecase/alurkerja` (worktree `/Users/fadlee/Projects/websiap-starterkit-alurkerja`), branched from `main` (`263e614176`). Not pushed.
- Current goal: **Phase 2 — Conditional logic, Approvals & Pages (SOP docs)** completed & verified (`TC-06`–`TC-08`, desktop 1280px & mobile 360px zero overflow / zero console errors, Worker 299 KB gzipped); ready to begin **Phase 3 — Files (R2), Data Sets, Collaboration & Reports**.
- Uncommitted or half-done: none (Phase 2 committed with this handoff).
- Checks: `bun run init-project --check` OK (`AlurkerjaDb`, no starter files edited), `bun run check` OK, `bun run test` passed (71/71 files, 705 passed, 8 skipped), `bun run build` OK (Worker 299 KB gzipped).

## Next

1. Start **Phase 3** (`docs/alurkerja/PLAN.md`):
   - R2 bucket `FILES` binding (`wrangler.jsonc` + `src/project/env.d.ts`) + `upload` routes for `file` widget & `file_upload` field + authorized download + `backupNote` + `userDeleted` cleanup (`TC-09`).
   - Data Sets (`ak_data_sets`, `ak_data_set_rows`): column editor, CSV/TSV import/export (`PasteImport`/`CopyTsv`), Dropdown lookup binding (`TC-10`).
   - Comments (`ak_comments`), in-app notifications (`ak_notifications`), realtime WebSocket Hibernation (`tag: 'alurkerja'`, `afterWrite` broadcast only) (`TC-12`).
   - Global search (`⌘+K` via `client.ts` `commands`/`search`), Reports table (`ListSpec` + `DataTable` + Saved Views + CSV export, `TC-11`), and append-only Activity Log (`ak_activity_log`).

## What exists

- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`.
- `src/durable-objects.ts`: exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migrations `alurkerja_0001_org`, `alurkerja_0002_workflows`, `alurkerja_0003_phase2`; Phase 0–2 RPC methods (`read`/`write`); `afterWrite` hook (`syncAfterWrite`).
  - `server.ts`, `workflows.ts`, `runs.ts`, `pages.ts`: org roles/groups + DO membership cache, Library/Folder CRUD + cycle/non-empty guards (checks folders, workflows, pages), Builder draft & immutable `ak_workflow_versions` publish, Runner + Stop Task + Reopen + Conditional Logic AST (`is_hidden` sync) + Task Permissions + multi-stage Approvals (`single`/`sequential`/`parallel` + append-only `ak_approvals`) + `ak_task_assignees` + timezone dynamic due dates + `Tugas Saya` + standalone tasks + versioned SOP Pages (`ak_pages`, `ak_page_revisions`).
  - `contract.ts`, `richtext.ts`, `dates.ts`, `logic.ts`, `diff.ts`: strict pure-TS parsers, pure-TS TipTap JSON sanitizer (zero TipTap imports in Worker), timezone due-date arithmetic, deterministic JSON AST evaluator & snippet interpolator, and structured workflow diff.
  - `client.ts`: sidebar nav (`Tugas Saya`, `Pustaka`, `Halaman SOP`, `Eksekusi`, `Ringkasan`, `Peran & Grup`), `session`, `roleLabel`, `navVisible` (hides `/app/mcp`, `/app/library`, `/app/pages` from `guest`), `logout`.
  - `app/`: `MyWork.tsx` (`/app`), `Library.tsx` (`/app/library`), `WorkflowBuilder.tsx` (`/app/workflows/:id`), `RunsList.tsx` (`/app/runs`), `RunDetail.tsx` (`/app/runs/:id`, reusing `LineEditor`), `Pages.tsx` (`/app/pages`, `/app/pages/:id`), `RichText.tsx` (client-only TipTap editor + React JSX renderer).
  - `admin/`: `Dashboard.tsx` (`/admin`), `OrgAccess.tsx` (`/admin/org`).
  - Tests: `alurkerja.test.ts` (`TC-01`, 5 tests), `phase1.test.ts` (`TC-02`–`TC-05`, 5 tests), `phase2.test.ts` (`TC-06`–`TC-08`, 3 tests).
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `phases/F1-mvp-core.md` (done), `phases/F2-logic-approvals-pages.md` (done), `spec-interactive.html`, `HANDOFF.md`, clickable `prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` already created in local `.wrangler/state` (do not reset).
- Key decisions: **MCP is Phase 4** (denied for `guest`); **`/app` is `Tugas Saya`**; R2 bucket `FILES` starts in Phase 3; inbound email (*Run via Email*) is deferred to Later; TipTap stays client-only.
- UI language: Indonesian (`id-ID`). Single-org architecture.
