# Handoff: RuangJadwal

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-31)

- Repository and branch: `usecase/ruangjadwal`, not pushed (the starter's repository is public; push only when the user agrees).
- Current goal: `PLAN.md` phase 5, the board. Phase 4 is done: the guided page goes from an empty school to a draft.
- Uncommitted or half-done: nothing.
- Checks: `bun run check` and `bun run test` pass; browser flow of all six steps at 1366 and 360 px, 40 classes at 1366 px (2026-12-31).

## Next

1. Phase 5: the board for one draft. `app-papan.html` of the prototypes has the behaviour. It needs a change that saves placements with `revision` (`addDraft` in `server.ts` shows how placements are checked), and a link from each draft and from the findings of Cek data that have `fix: null`.
2. `spec-interactive.html` still shows the SPEC of 2026-12-30; bring it up to date or take it out.

## What exists

In `src/features/jadwal/`:

- `rules.ts`, `solver.ts`: the timetable rules and the solver (`compile`, `open`, `createSolver`). `State` of `contract.ts` is also a `School`, so both take it as it is.
- `check.ts`: `checkData` (before generating) and `statusOf` (what a timetable misses, in the words the board must use too).
- `app/generate/`: `worker.ts` runs the solver; `run.tsx` (`useRun()`) lives above the steps and saves the result. `app/guide/Make.tsx` is step 6, `Drafts.tsx` the list.
- `contract.ts`: `State`, `LIMITS`, and `CHANGES`: every change with its input. `store.ts`: SQL and the `Data` of one term; `server.ts`: what each change does; `import.ts`, `sample.ts`.
- API: `GET /api/admin/jadwal?term=` and `POST /api/admin/jadwal/<change>` with `{ term, input }`, which answers only the parts of the state it touched. `GET /api/admin/jadwal/draft?id=` has the placements of one draft; `state.drafts` only names them.
- `data.ts` (hours, sharing out, steps, names), `bells.ts` (a pattern as a few numbers), `times.ts` (marks): pure, used by page and server.
- `app/school.tsx`: `useSchool()`: `save(name, input)`; an input that is a function gets the latest state, so quick changes do not undo each other. `app/guide/`: the page, one file per step; `app/import/`.
- `testing/`: `school.ts` makes schools with a known solution, `check.ts` is a second, slow version of the hard rules, `bench.ts` measures the gate.
- `docs/ruangjadwal/prototypes/`: the screens; for steps 1 to 5 the app is now ahead of them.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/ruangjadwal/prototypes 8080`.
- Rules and the KMI test case to learn from: the Absensi Santri repository, branch `refactor/structure`, `apps/web/src/features/jadwal/lib/scheduler/`.
- Empty periods of a class can be forced by the data: sections between breaks of an odd length need single periods. Cek data does not say so yet.
- Solver timing: `bun src/features/jadwal/testing/bench.ts`, on a quiet machine (with the test suite beside it, it takes about four times as long).
- Choices made in `rules.ts` where SPEC is silent: only an entry of kind `other` is a break, not an unlabelled gap; a lesson without its own rooms stores `room: null` and follows its class's home room; an empty first period counts as a gap of the class, one marked "Tidak bisa" does not.
- A new change: an entry in `CHANGES`, a function in `changes` of `server.ts`, and `data.touch(...)` for what it wrote (`Data`'s own methods do that).
- Browser checks need an empty school, so run them on a copy of the project with its own `.wrangler`, not on the local data.
