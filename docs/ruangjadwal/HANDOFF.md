# Handoff: RuangJadwal

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-30)

- Repository and branch: `usecase/ruangjadwal`, not pushed (the starter's repository is public; push only when the user agrees).
- Current goal: `PLAN.md`. `SPEC.md` was approved by the user on 2026-12-30.
- Uncommitted or half-done: `PLAN.md` and the prototypes are still the template.
- Checks: `bun run check` and `bun run test` passed when the project was made; only documents changed since.

## Next

1. Write the plan (`websiap-plan`). The SPEC's open questions do not block it.
2. Build the rules and solver first, without UI: they decide whether the app is worth finishing. Prototype the board (`websiap-prototype`) after that.

## What exists

Nothing beyond the starter and these documents.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/ruangjadwal/prototypes 8080`.
- Rules and the KMI test case to learn from: the Absensi Santri repository, branch `refactor/structure`, `apps/web/src/features/jadwal/lib/scheduler/`.
