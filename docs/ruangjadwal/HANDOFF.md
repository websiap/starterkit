# Handoff: RuangJadwal

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-31)

- Repository and branch: `usecase/ruangjadwal`, not pushed (the starter's repository is public; push only when the user agrees).
- Current goal: `PLAN.md` phase 2. The prototypes (the guided page "Susun jadwal" and the board) wait for the user's review.
- Uncommitted or half-done: nothing.
- Checks: `bun run check` passes; `bun run test` last ran in full at the end of phase 1, since then only a solver test (passes), documents and prototypes changed (2026-12-31).

## Next

1. The user reviews the prototypes. These are in them, or came out of the test with a real school, and are not in SPEC yet; put in SPEC what is approved, then adjust `PLAN.md` phases 3 to 5:
   - One guided page of six steps replaces the separate screens for data, lessons and generating; each step shows what is missing.
   - "Hitung kebutuhan guru": classes, hours per class and a full load give the teachers needed, compared with those registered; also per subject.
   - A teacher has the subjects taught, a subject its room and whether it needs a teacher, a class its level; the school has a full load. "Bagikan otomatis" shares out the lessons with these.
   - A lesson has 0 to 10 teachers (now 1 to 5): activities have none, a halaqah has many.
   - A bell pattern has up to 24 entries a day (now 16): a boarding school goes from dawn to night.
   - "Mulai dari" when generating: an empty timetable, or a draft whose locked lessons and other classes stay.
   - "Keluarkan ..., taruh di sini" on a refused place: the lessons in the way go back to the tray.
2. The same for the findings in [`REVIEW.md`](REVIEW.md): faults of the prototype, what the guided page misses, and what SPEC does not have.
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
