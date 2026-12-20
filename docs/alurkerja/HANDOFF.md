# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-20)

- Repository and branch: `usecase/alurkerja` (worktree `/Users/fadlee/Projects/websiap-starterkit-alurkerja`), branched from `main` (`263e614176`). Not pushed.
- Current goal: Phase 0 implemented & verified (`TC-01`); ready to begin **Phase 1 — MVP core** (`alurkerja_0002_workflows`) after optional prototype review.
- Uncommitted or half-done: none (committed with Phase 0).
- Checks: `bun run init-project --check` OK (`AlurkerjaDb`, no starter files edited), `bun run check` OK, `bun run test` passed (69/69 files, 695 passed, 8 skipped), `bun run build` verified.

## Next

1. Optionally run a quick visual check of `docs/alurkerja/prototypes/` (`python3 -m http.server -d docs/alurkerja/prototypes 8080`) or `/admin/org` in `bun run dev` (`admin` / `Password123!@#`).
2. Start **Phase 1** (`PLAN.md`): migration `alurkerja_0002_workflows`, Library & Folder CRUD, Workflow Builder v1, Draft → Publish, Workflow Runner + Stop Task + Role Assignment + Dynamic Due Dates, and `My Work` v1 (`TC-02`–`TC-05`).

## What exists

- `src/project/config.ts`: `appName: 'AlurKerja'`, `areas: 'combined'`, `disabled: ['notes', 'home']`.
- `src/durable-objects.ts`: exports `Db as AlurkerjaDb`.
- `src/features/alurkerja/`:
  - `plugin.ts`: migration `alurkerja_0001_org` (`ak_memberships`, `ak_groups`, `ak_group_members`), RPC methods (`alurkerjaGetMembership`, `alurkerjaListMembers`, `alurkerjaSetMemberRole`, `alurkerjaListGroups`, `alurkerjaSaveGroup`, `alurkerjaDeleteGroup`).
  - `settings.ts`: `alurkerja.timezone`, `alurkerja.dateFormat`.
  - Routes: `/` (SSR landing), `/app` (`Home`), `/admin` (`Dashboard`), `/admin/org` (`OrgAccess`), `/api/alurkerja/me`, `/api/admin/alurkerja/members`, `/api/admin/alurkerja/members/:id`, `/api/admin/alurkerja/groups`, `/api/admin/alurkerja/groups/:id`.
  - `alurkerja.test.ts`: covers `TC-01` and landing page.
- `docs/alurkerja/`: approved `SPEC.md`, `PLAN.md`, `HANDOFF.md`, clickable `prototypes/`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Phase order decided by user: **MCP is Phase 4** (right after Phase 3). Inbound email (*Run via Email* via Cloudflare Email Routing) is **deferred** to Later. R2 bucket `FILES` will be provisioned starting in Phase 3.
- UI language: Indonesian (`id-ID`). Single-org architecture.
