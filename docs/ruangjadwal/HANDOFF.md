# Handoff: RuangJadwal

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-31)

- Repository and branch: `usecase/ruangjadwal`, not pushed (the starter's repository is public; push only when the user agrees).
- Current goal: `PLAN.md` phases 0 and 1, up to the decision gate (approved by the user on 2026-12-31).
- Uncommitted or half-done: nothing. The prototypes are still the template (phase 2).
- Checks: `bun run check` and `bun run test` passed when the project was made; only documents changed since.

## Next

1. Phase 0, step 1: `src/project/config.ts`, then the plugin `jadwal` with its schema.
2. Phase 1: rules and solver, without UI. Stop at the decision gate and report.

## What exists

Nothing beyond the starter and these documents.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/ruangjadwal/prototypes 8080`.
- Rules and the KMI test case to learn from: the Absensi Santri repository, branch `refactor/structure`, `apps/web/src/features/jadwal/lib/scheduler/`.
