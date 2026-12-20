# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-20)

- Repository and branch: `usecase/alurkerja` (worktree `/Users/fadlee/Projects/websiap-starterkit-alurkerja`), branched from `main` (`263e614176`). Not pushed.
- Current goal: Phase 0 implemented & hardened (`TC-01` + cache, role sync, and client hooks); ready to start **Phase 1 — MVP core** (`docs/alurkerja/phases/F1-mvp-core.md`).
- Uncommitted changes (ready to commit or review before Phase 1):
  - `docs/alurkerja/SPEC.md`, `docs/alurkerja/PLAN.md`, `docs/alurkerja/spec-interactive.html`, `docs/alurkerja/phases/F1-mvp-core.md` (removed `F0-example.md`), `docs/alurkerja/HANDOFF.md`, `AGENTS.project.md`.
  - `src/features/alurkerja/server.ts`, `plugin.ts`, `client.ts`, `alurkerja.test.ts`.
- Checks: `bun run init-project --check` OK (`AlurkerjaDb`, no starter files edited), `bun run check` OK, `bun run test` passed (69/69 files, 697 passed, 8 skipped).

## Next

1. Commit the pre-Phase 1 doc refinements & Phase 0 hardening (or review `spec-interactive.html` / `prototypes/` first).
2. Begin **Phase 1, Step 1** in `docs/alurkerja/phases/F1-mvp-core.md`: add migration `alurkerja_0002_workflows` (`ak_folders`, `ak_workflows`, `ak_workflow_versions`, `ak_workflow_runs`, `ak_task_runs`, `ak_task_assignees`, `ak_standalone_tasks`), `schemaVersion: 1` + pure-TS TipTap JSON validator, and `alurkerja.timezone`-aware due-date calculator.

## What exists

- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`.
- `src/durable-objects.ts`: exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migration `alurkerja_0001_org` (`ak_memberships`, `ak_groups`, `ak_group_members`), RPC methods (`alurkerjaGetMembership`, `alurkerjaListMembers`, `alurkerjaSetMemberRole`, `alurkerjaListGroups`, `alurkerjaSaveGroup`, `alurkerjaDeleteGroup`), and `afterWrite` hook (`syncAfterWrite`).
  - `server.ts`: DO in-memory membership cache (`WeakMap<SqlStorage, Map<number, OrgMembership>>`) with synchronous invalidation and `users.role` sync on starter `updateUser`.
  - `client.ts`: `session`, `roleLabel`, `navVisible` (hides `/app/mcp` from `guest`), and `logout` hooks.
  - `settings.ts`: `alurkerja.timezone`, `alurkerja.dateFormat`.
  - Routes: `/` (SSR landing), `/app` (`Home`, becomes `Tugas Saya` in Phase 1), `/admin` (`Dashboard`), `/admin/org` (`OrgAccess`), `/api/alurkerja/me`, `/api/admin/alurkerja/members`, `/api/admin/alurkerja/members/:id`, `/api/admin/alurkerja/groups`, `/api/admin/alurkerja/groups/:id`.
  - `alurkerja.test.ts`: 5 tests covering `TC-01`, landing page, `updateUser` role sync/cache invalidation, and `client.ts` `roleLabel`/`navVisible`/`logout`.
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `phases/F1-mvp-core.md`, populated `spec-interactive.html`, `HANDOFF.md`, clickable `prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Key user decisions (2026-12-20): **MCP is Phase 4** (denied for `guest`); **`/app` becomes `Tugas Saya`** in Phase 1; R2 bucket `FILES` starts in Phase 3; inbound email (*Run via Email*) is deferred to Later; TipTap runs client-only (server TipTap JSON validator stays pure TS to keep Worker < 3 MB gzipped).
- UI language: Indonesian (`id-ID`). Single-org architecture.
