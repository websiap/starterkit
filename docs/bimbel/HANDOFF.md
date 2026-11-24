# Handoff: bimbel

## Where the work stands (2026-11-24)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`, made from `main` at `0b87207`. Nothing pushed.
- The user set the goal (2026-11-24) of finishing every PLAN phase with work committed in steps. Release (`bimbel/v0.1.0`) and deployment still need a separate request.
- Phases 0 to 8 are done and committed (see the PLAN log). Step status lives in [PLAN.md](PLAN.md); this file only says where to pick up.
- Naming: the project is called **bimbel** everywhere. Never use the reference app's name as a project term.

## Next

The seed script (`bun run seed`, phase 0's last item), then PLAN phase 9 (release acceptance: SPEC §10 green, backup and restore, manual pass). The seed is written through the HTTP APIs (branches, staff, teachers, students, assign, sessions); it must refuse to run twice.

## What exists

- `src/features/bimbel/`: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, every table of SPEC §3), `settings.ts`, `contract.ts` (types, parsers, error helpers shared with the browser), `access.ts` (`actorOf`, `meOf`, `scopeBranch`, `activeBranch`), `audit.ts`, `http.ts` (route helpers: `reply`, `ids`, `branchQuery`), `client.ts`, `app/` (React pages, `me.ts` holds the role the `session` hook loads), `routes/`, `test-support.ts` (test helpers, never imported by the Worker).
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, role labels. The plugin serves `/` (redirect to `/app`), `/app` (Beranda) and `/admin` (leaves for `/app`).
- UI helpers in `app/`: `branch.tsx` (`useBranch`, `BranchPicker`, `branchParam`, `NeedBranch`), `fields.tsx` (`Field`), `me.ts`. Forms use `FormDialog` from `@/features/auth/admin/UserDialogs`; paged lists use `useDataTable` with `extra: ['cabang', …]` so the branch stays in the URL.
- Tests: `test-support.ts` has `api()` (central admin plus `get/post/put/patch/del`), `newBranch`, `newStaff`, `withSql`.
- Server rules shared by phases: `assignment.ts` (quota, level, branch checks, `unassign`, `recheckTeacher`), `billing.ts` (`tariffFor`, `insertBill`), `time.ts` (business-timezone dates, school year). `GET /api/bimbel/defaults` feeds `useDefaults()` (fee, lesson days, today).
- Server functions return `{ error, status }` for failures (`isError`); routes pass the result to `reply()`.

## Good to know

- Tailwind in dev does not pick up the classes of a brand-new component file until the dev server restarts (a missing `md:grid-cols-2` looked like a layout bug). Stop it by its PID (`ss -ltnp | grep :5180`), not `pkill`.
- Dev: `bun run dev -- --port 5180`; the local account is `admin` / `Password123!@#` (create it on `/setup` or by `POST /api/auth/register` when local data is new). Do not reset `.wrangler/state`.
- Browser checks: Playwright (`playwright-core` from another project's `node_modules`, Chromium from `~/.cache/ms-playwright`), see the scripts in the session scratchpad if it still exists.
- Prototypes (`docs/bimbel/prototypes/`, `spec-interactive.html`) are the visual reference; serve `docs/bimbel` with `python3 -m http.server`.
- Reference source: `opensrc path imismaindra/SIMANLES` (behaviour only).
