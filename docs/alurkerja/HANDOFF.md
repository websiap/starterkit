# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-20)

- Repository and branch: `usecase/alurkerja` (worktree `/Users/fadlee/Projects/websiap-starterkit-alurkerja`), branched from `main` (`263e614176`). Not pushed.
- Current goal: **Phase 1 — MVP core** completed & verified (`TC-02`–`TC-05`, desktop 1280px & mobile 360px zero overflow / zero console errors, Worker 291 KB gzipped); ready to begin **Phase 2 — Conditional logic, Approvals & Pages (SOP docs)**.
- Uncommitted or half-done: none (Phase 1 committed with this handoff).
- Checks: `bun run init-project --check` OK (`AlurkerjaDb`, no starter files edited), `bun run check` OK, `bun run test` passed (70/70 files, 702 passed, 8 skipped), `bun run build` OK (Worker 291 KB gzipped).

## Next

1. Start **Phase 2** (`docs/alurkerja/PLAN.md`):
   - Conditional Logic JSON AST engine (pure TS shared by client preview & server validation, zero `eval`) + visual `Logika` tab in Workflow Builder (`TC-06`).
   - Compare with published diff view before Publish.
   - `table` form field & `snippet` display widget (`{{field}}`).
   - Task permissions & Approvals (`single`, `sequential`, `parallel`) with append-only `ak_approvals` log (`TC-07`).
   - Versioned SOP Pages (`ak_pages`, `ak_page_revisions`) + `page` widget (`TC-08`).

## What exists

- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`.
- `src/durable-objects.ts`: exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migrations `alurkerja_0001_org` & `alurkerja_0002_workflows`, Phase 0–1 RPC methods (`read`/`write`), and `afterWrite` hook (`syncAfterWrite`).
  - `server.ts`, `workflows.ts`, `runs.ts`: org roles/groups + DO membership cache, Library/Folder CRUD + cycle/non-empty guards, Builder draft & immutable `ak_workflow_versions` publish, Runner + Stop Task + Reopen + `ak_task_assignees` + timezone dynamic due dates + `Tugas Saya` + standalone tasks.
  - `contract.ts`, `richtext.ts`, `dates.ts`: strict pure-TS parsers, pure-TS TipTap JSON sanitizer (zero TipTap imports in Worker), and `Intl` timezone due-date & weekend-skipping arithmetic.
  - `client.ts`: sidebar nav (`Tugas Saya`, `Pustaka`, `Eksekusi`, `Ringkasan`, `Peran & Grup`), `session`, `roleLabel`, `navVisible` (hides `/app/mcp` and `/app/library` from `guest`), `logout`.
  - `app/`: `MyWork.tsx` (`/app`), `Library.tsx` (`/app/library`), `WorkflowBuilder.tsx` (`/app/workflows/:id`), `RunsList.tsx` (`/app/runs`), `RunDetail.tsx` (`/app/runs/:id`), `RichText.tsx` (client-only TipTap editor + React JSX renderer).
  - `admin/`: `Dashboard.tsx` (`/admin`), `OrgAccess.tsx` (`/admin/org`).
  - Tests: `alurkerja.test.ts` (`TC-01`, 5 tests) and `phase1.test.ts` (`TC-02`–`TC-05` + TipTap sanitizer, 5 tests).
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `phases/F1-mvp-core.md` (done), `spec-interactive.html`, `HANDOFF.md`, clickable `prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` already created in local `.wrangler/state` (do not reset).
- Key decisions: **MCP is Phase 4** (denied for `guest`); **`/app` is `Tugas Saya`**; R2 bucket `FILES` starts in Phase 3; inbound email (*Run via Email*) is deferred to Later; TipTap stays client-only.
- UI language: Indonesian (`id-ID`). Single-org architecture.
