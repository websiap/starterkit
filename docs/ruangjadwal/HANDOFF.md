# Handoff: RuangJadwal

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Repository and branch: `usecase/ruangjadwal`, not pushed (the starter's repository is public; push only when the user agrees).
- Current goal: release 0.1.0. Its catalog entry and notes are in `src/project/`; pushing the branch and the tag `ruangjadwal/v0.1.0` waits for the user's word. Phases 1 to 9 of `PLAN.md` are done; a trial was deployed on 2026-12-31 (Worker `ruangjadwal`, the user's account).
- Uncommitted or half-done: nothing. The user deployed the six sample schools; the name asked when publishing is committed, not deployed.
- Checks: `bun run check` and `bun run test` pass (2027-01-01, with the starter's `main` merged); the whole flow from `/setup` to paper and a backup, in a production build at 1366 and 360 px (2026-12-31, before phase 9); the rules of phase 9 in a dev copy at both sizes. On a busy machine the suite has tests that pass the limit of 5 seconds; run those files again with `--maxWorkers=2` before looking for a fault.

## Next

1. The user makes the admin on `/setup` of the trial and tries the app. Deploy again only when asked (`bun run deploy`); the class name `RuangjadwalDb` must not change any more. The production secrets are in a private file on the user's computer, outside the repository.
2. To look at after some use: CPU time in Cloudflare's logs for `saveDraft` and `publishDraft`, and rows read a day.
3. Open an exported file once in Excel or LibreOffice, and print once on paper; here the file was read back as XML and the pages as PDF.
4. To ask after some use: whether the priority "Jumlah jam kelas merata tiap hari" should stay "Penting" by default. It gives classes with many free periods some more empty ones (numbers in the log of `PLAN.md`).

## What exists

In `src/features/jadwal/`:

- `rules.ts`, `solver.ts`: the timetable rules and the solver (`compile`, `open`, `createSolver`). `State` of `contract.ts` is also a `School`, so both take it as it is.
- Rules of the school (SPEC 13): `SchoolRule` in `rules.ts`, `ruleText` in `data.ts`, `checkRules` in `check.ts`, `app/guide/Rules.tsx`. `Data.forgetInRules` takes deleted records out of them. A snapshot has `rules: []`, and one from before phase 9 has none, which `snapshotOf` fills in.
- `check.ts`: `checkData` (before generating) and `statusOf` (what a timetable misses, in the words the board must use too).
- `board.ts`: what the board does with a timetable (`placesFor`, `take`, `lock`, `recap`, `lanes`), pure. `app/board/`: `Page.tsx` loads a timetable, `View.tsx` keeps what is shown, `editor.ts` keeps undo and saving, `Board.tsx` the choice and the bar, `Everything.tsx` / `Calendar.tsx` / `Recap.tsx` the views, `hands.ts` the mouse and the arrow keys.
- `publish.ts`: `freeze` (the data a published timetable keeps, a `State`) and `publicOf` (what the link and members get, every field named). `compare.ts`: `differences`. `app/timetables/`: the page Jadwal, the list of timetables (also below step 6), publishing, the link. `app/viewer/`: the published timetable for a phone, in the app (`Member.tsx`) and on `/j/<code>` (`entry.tsx`, its own small bundle). `app/board/Reading.tsx` shows a published one with the board's views; `Frozen` gives them its data.
- `app/print/`: `pages.ts` says what goes on each sheet (pure, in millimetres), `Sheets.tsx` draws them, `Paper.tsx` puts them in their own document at the end of `<body>`, `Page.tsx` is `/app/jadwal/cetak`. `app/export/`: `sheets.ts` (what is in the Excel file, pure), `xlsx-write.ts`, `excel.ts` (`useExcel`, the download).
- `app/generate/`: `worker.ts` runs the solver; `run.tsx` (`useRun()`) lives above the steps and saves the result. `app/guide/Make.tsx` is step 6.
- `contract.ts`: `State`, `LIMITS`, and `CHANGES`: every change with its input. `store.ts`: SQL and the `Data` of one term; `server.ts`: what each change does; `import.ts`, `sample.ts` (the six sample schools; `SAMPLES` in `contract.ts` names them for the page).
- API: `GET /api/admin/jadwal?term=` and `POST /api/admin/jadwal/<change>` with `{ term, input }`, which answers only the parts of the state it touched. `GET /api/admin/jadwal/draft?id=` has the placements of one draft; `state.drafts` only names them.
- `data.ts` (hours, sharing out, steps, names), `bells.ts` (a pattern as a few numbers), `times.ts` (marks): pure, used by page and server.
- `app/school.tsx`: `useSchool()`: `save(name, input)`; an input that is a function gets the latest state, so quick changes do not undo each other. `app/guide/`: the page, one file per step; `app/import/`.
- `testing/`: `school.ts` makes schools with a known solution, `check.ts` is a second, slow version of the hard rules, `bench.ts` measures the gate, `app.ts` opens a school on the real server for tests.
- `docs/ruangjadwal/prototypes/`: the screens; for steps 1 to 5 the app is now ahead of them.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/ruangjadwal/prototypes 8080`.
- Rules and the KMI test case to learn from: the Absensi Santri repository, branch `refactor/structure`, `apps/web/src/features/jadwal/lib/scheduler/`.
- Cards and places on the board have no handlers: the board reads `data-b` (block) and `data-s` (spot) from the page. A place must lie above the chosen card, because moving it by one period puts the place on the card itself.
- What the public link shows is kept in memory (`readPublished` in `store.ts`). A change that touches `terms` or `link` forgets it; a new change of what is published must touch one of them.
- Publishing raises `revision`, so the page reads the timetable again with its `snapshot` (`draftKey` has the revision).
- A term's lessons are read from `jadwal_terms.lessons`, written by `Data.store()` at the end of a change. Change lessons only through `Data`; `state()` of `testing/app.ts` compares the row with the tables in every test. `usage.test.ts` guards what a page costs.
- A backup file is for `sqlite3`. A Durable Object takes at most 100 KB per statement and cannot turn foreign keys off, so loading one there needs the way of `backup.test.ts`, and a published timetable of 40 classes (165 KB in one statement) needs parameters. After a mistake, use Cloudflare's point-in-time recovery (30 days).
- Empty periods of a class can be forced by the data: sections between breaks of an odd length need single periods. Cek data does not say so yet. Nor does it see that long blocks do not fit in one room: six blocks of 6 periods need six days, also when the hours would fit.
- Lessons that must be at the same time only move by hand to a time that is free for all of them; in a full school other lessons must be taken out first.
- Solver timing: `bun src/features/jadwal/testing/bench.ts`, on a quiet machine (with the test suite beside it, it takes about four times as long).
- Choices made in `rules.ts` where SPEC is silent: only an entry of kind `other` is a break, not an unlabelled gap; a lesson without its own rooms stores `room: null` and follows its class's home room; an empty first period counts as a gap of the class, one marked "Tidak bisa" does not.
- A new change: an entry in `CHANGES`, a function in `changes` of `server.ts`, and `data.touch(...)` for what it wrote (`Data`'s own methods do that).
- Browser checks need an empty school, so run them on a copy of the project with its own `.wrangler`, not on the local data.
