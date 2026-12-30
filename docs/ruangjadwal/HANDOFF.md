# Handoff: RuangJadwal

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-31)

- Repository and branch: `usecase/ruangjadwal`, not pushed (the starter's repository is public; push only when the user agrees).
- Current goal: none until the user decides at the gate in `PLAN.md`. Phases 0 and 1 are done; the solver passed.
- Uncommitted or half-done: nothing. The prototypes are still the template (phase 2).
- Checks: `bun run check` and `bun run test` pass (2026-12-31).

## Next

1. The user agrees to go on after the gate.
2. Phase 2: prototypes of Papan, Pelajaran, and Buat jadwal (`websiap-prototype`), for the user to review.

## What exists

In `src/features/jadwal/`:

- `schema.ts`: every table of SPEC 3. No `Db` methods yet; the start page is empty.
- `rules.ts`: `compile(school)` makes the model; `open(model, placements)` a `Timetable`; `conflicts`, `why`, `refusalText`, and `whyText` for the board and the reasons.
- `solver.ts`: `keep(...)` says what stays, `createSolver(...)` works in steps (`run`, `progress`, `result`).
- `testing/`: `school.ts` makes schools with a known solution, `check.ts` is a second, slow version of the hard rules for tests, `bench.ts` measures the gate.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/ruangjadwal/prototypes 8080`.
- Rules and the KMI test case to learn from: the Absensi Santri repository, branch `refactor/structure`, `apps/web/src/features/jadwal/lib/scheduler/`.
- Solver timing: `bun src/features/jadwal/testing/bench.ts`, on a quiet machine (with the test suite beside it, it takes about four times as long).
- Choices made in `rules.ts` where SPEC is silent: only an entry of kind `other` is a break, not an unlabelled gap; a lesson without its own rooms stores `room: null` and follows its class's home room; an empty first period counts as a gap of the class, one marked "Tidak bisa" does not.
