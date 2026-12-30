# Handoff: RuangJadwal

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-31)

- Repository and branch: `usecase/ruangjadwal`, not pushed (the starter's repository is public; push only when the user agrees).
- Current goal: `PLAN.md` phase 2. The three prototypes are made and wait for the user's review.
- Uncommitted or half-done: nothing.
- Checks: `bun run check` and `bun run test` pass (2026-12-31).

## Next

1. The user reviews the prototypes. Two things in them are not in SPEC yet; put them in SPEC sections 9 and 10 when approved, or take them out:
   - Buat jadwal asks what to start from ("Mulai dari"): an empty timetable, or a draft whose locked lessons and other classes stay.
   - On a full board most places are refused, so a refused place offers "Keluarkan ..., taruh di sini": the lessons in the way go back to the tray.
2. Test the solver with the school's anonymised data once the user gives a copy (allowed on 2026-12-31).
3. Phase 3: data.

## What exists

In `src/features/jadwal/`:

- `schema.ts`: every table of SPEC 3. No `Db` methods yet; the start page is empty.
- `rules.ts`: `compile(school)` makes the model; `open(model, placements)` a `Timetable`; `conflicts`, `why`, `refusalText`, and `whyText` for the board and the reasons.
- `solver.ts`: `keep(...)` says what stays, `createSolver(...)` works in steps (`run`, `progress`, `result`).
- `testing/`: `school.ts` makes schools with a known solution, `check.ts` is a second, slow version of the hard rules for tests, `bench.ts` measures the gate.
- `docs/ruangjadwal/prototypes/`: the screens, with their own small rules and solver in `assets/data.js`.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/ruangjadwal/prototypes 8080`.
- Rules and the KMI test case to learn from: the Absensi Santri repository, branch `refactor/structure`, `apps/web/src/features/jadwal/lib/scheduler/`.
- Solver timing: `bun src/features/jadwal/testing/bench.ts`, on a quiet machine (with the test suite beside it, it takes about four times as long).
- Choices made in `rules.ts` where SPEC is silent: only an entry of kind `other` is a break, not an unlabelled gap; a lesson without its own rooms stores `room: null` and follows its class's home room; an empty first period counts as a gap of the class, one marked "Tidak bisa" does not.
