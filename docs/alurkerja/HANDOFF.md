# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-21)

- Repository and branch: `usecase/alurkerja` (worktree `/Users/fadlee/Projects/websiap-starterkit-alurkerja`), branched from `main` (`263e614176`). Not pushed.
- Current goal: **Phase 3 — Files (R2), Data Sets, Collaboration & Reports** completed & verified (`TC-09`–`TC-12`, desktop 1280px & mobile 360px zero overflow / zero console errors, Worker 319 KB gzipped); ready to begin **Phase 4 — MCP (AI Agent integration)**.
- Uncommitted or half-done: none (Phase 3 committed with this handoff).
- Checks: `bun run init-project --check` OK (`AlurkerjaDb`, no starter files edited), `bun run check` OK, `bun run test` passed (72/72 files, 709 passed, 8 skipped), `bun run build` OK (Worker 319 KB gzipped).

## Next

1. Start **Phase 4 — MCP (AI Agent integration)** (`docs/alurkerja/PLAN.md`):
   - Create `src/features/alurkerja/tools.ts` exporting Indonesian `consent: ToolConsent` (`read`, `write`) for OAuth consent.
   - Register read tools (`alurkerja.workflowList`, `alurkerja.workflowGet`, `alurkerja.pageSearch`, `alurkerja.pageGet`, `alurkerja.dataSetList`, `alurkerja.dataSetQuery`, `alurkerja.runList`, `alurkerja.runGet`, `alurkerja.myWork`) under `mcp:read`.
   - Register write tools (`alurkerja.runStart`, `alurkerja.taskComplete`, `alurkerja.taskUpdateFields`, `alurkerja.approvalDecide`, `alurkerja.commentAdd`, `alurkerja.taskCreate`) under `mcp:write`.
   - Enforce `orgRole` ownership/isolation in DO and explicitly deny `guest` (`"Akses MCP tidak tersedia untuk peran Guest."`) on every `alurkerja.*` tool (`TC-13`).

## What exists

- `wrangler.jsonc`: Durable Object `AlurkerjaDb` + R2 bucket binding `FILES` (`alurkerja-files`).
- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`.
- `src/project/env.d.ts`: declares `FILES: R2Bucket`.
- `src/durable-objects.ts`: exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migrations `alurkerja_0001_org`..`alurkerja_0004_phase3`; Phase 0–3 RPCs (`read`/`write`); WebSocket Hibernation (`init`, `fetch`, `webSocketMessage`/`Close`/`Error`); `afterWrite` (`syncAfterWrite` + `realtime.flush`); `userDeleted` (`deleteUserR2Files`).
  - DO modules: `server.ts`, `workflows.ts`, `runs.ts`, `pages.ts`, `files.ts`, `datasets.ts`, `collab.ts`, `reports.ts`, `activity.ts`, `realtime.ts`.
  - Worker/shared modules: `uploads.ts`, `csv.ts`, `contract.ts`, `richtext.ts`, `dates.ts`, `logic.ts`, `diff.ts`, `settings.ts` (`timezone`, `dateFormat`, `maxUploadMb`).
  - `client.ts`: sidebar nav (`Tugas Saya`, `Pustaka`, `Halaman SOP`, `Eksekusi`, `Data Set`, `Laporan`, `Ringkasan`, `Peran & Grup`, `Log Aktivitas`), `header: { app: NotificationBell }`, `backupNote: R2BackupNote`, `commands`, `search` (`⌘+K`), `session`, `roleLabel`, `navVisible` (hides `/app/mcp`, `/app/library`, `/app/pages`, `/app/datasets`, `/app/reports` from `guest`), `logout`.
  - SPA pages: `MyWork.tsx`, `Library.tsx`, `WorkflowBuilder.tsx`, `RunsList.tsx`, `RunDetail.tsx`, `Pages.tsx`, `DataSets.tsx`, `Reports.tsx`, `CommentsPanel.tsx`, `NotificationBell.tsx`, `R2BackupNote.tsx`, `live.ts`, `RichText.tsx`, `admin/Dashboard.tsx`, `admin/OrgAccess.tsx`, `admin/ActivityLog.tsx`.
  - Tests: `alurkerja.test.ts` (`TC-01`), `phase1.test.ts` (`TC-02`–`TC-05`), `phase2.test.ts` (`TC-06`–`TC-08`), `phase3.test.ts` (`TC-09`–`TC-12`).
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `phases/F1-mvp-core.md`, `phases/F2-logic-approvals-pages.md`, `phases/F3-files-datasets-collab-reports.md`, `spec-interactive.html`, `HANDOFF.md`, `prototypes/`.

## Good to know

- Dev: `bun run dev` (already running on `http://localhost:5173`); local account `admin` / `Password123!@#` in `.wrangler/state` (do not reset).
- Key decisions: **MCP is Phase 4** (denied for `guest`); **`/app` is `Tugas Saya`**; R2 bucket `FILES` is active (private files under `users/<ownerId>/...` cleaned on `userDeleted`, org files under `org/...`); inbound email deferred to Later; TipTap stays client-only.
- UI language: Indonesian (`id-ID`). Single-org architecture.
