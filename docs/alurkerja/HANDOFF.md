# Handoff: AlurKerja

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-20)

- Repository and branch: `usecase/alurkerja` (worktree `/Users/fadlee/Projects/websiap-starterkit-alurkerja`), branched from `main` (`263e614176`). Not pushed.
- Current goal: Phase 0 (`PLAN.md`) — user review of clickable prototypes (`docs/alurkerja/prototypes/`) and Open questions 1–4 in `SPEC.md`.
- Uncommitted or half-done: clickable prototypes built and verified; ready to commit.
- Checks: `bun run init-project --check` OK (`AlurkerjaDb`, no starter files edited), `bun run check` OK, `bun run test` passed (71/71 files, 716 passed, 1 skipped).

## Next

1. Review prototypes: `python3 -m http.server -d docs/alurkerja/prototypes 8080` and open `http://localhost:8080/`.
2. Confirm Open questions 1–4 in `SPEC.md` and approve `SPEC.md`.
3. Begin Phase 0 implementation (`src/project/config.ts`, org roles & groups migration `alurkerja_0001_org`).

## What exists

- `src/durable-objects.ts`: exports `Db as AlurkerjaDb`.
- `wrangler.jsonc`, `package.json`, `src/project/config.ts`: initialized with worker name `alurkerja` and app name `AlurKerja`.
- `AGENTS.project.md`, `docs/alurkerja/SPEC.md`, `docs/alurkerja/PLAN.md`, `docs/alurkerja/HANDOFF.md`.
- `docs/alurkerja/prototypes/`: 8 interactive screens (`index.html`, `app-my-work.html`, `app-library.html`, `app-builder.html`, `app-run.html`, `app-pages.html`, `app-datasets.html`, `app-reports.html`, `app-admin.html`) backed by `localStorage` and role switching (`admin`/`builder`/`user`/`guest`).

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/alurkerja/prototypes 8080`.
- Phase order decided by user: **MCP is Phase 4** (right after Phase 3, before Scheduling/Email/Webhooks in Phase 5).
- UI language: Indonesian (`id-ID`). Single-org architecture.
