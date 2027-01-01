# RuangJadwal: build plan

Status: phases 1 to 9 done; a trial is deployed (2026-12-31). Requirements: [`SPEC.md`](SPEC.md); screens: [`prototypes/`](prototypes/index.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

The riskiest part comes first: phase 1 builds the rules and the solver without any UI, and a decision gate follows it. If the solver cannot fill the target size, the work stops there and the user decides.

## Execution rules

- Commit to `usecase/ruangjadwal`, never merge it into the starter's `main`. Commits stay local: push, deploy, and release only when the user asks. Take starter changes with `bun run sync-upstream`.
- One plugin, `src/features/jadwal/`; `Db` methods, migrations, and tables start with `jadwal`. Access is resolved in the Durable Object.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`.
- Timetable rules live only in `rules.ts`. The solver, the board, and the server import it.
- Each step ends with `bun run check` and `bun run test`; a step with a page also with a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- A piece from another `usecase/*` branch is copied with its tests, never imported. No starter file is edited.
- Test data is generated. Never commit real names of teachers or students.
- Rewrite `HANDOFF.md` at the end of every session.

## Phases

### 0. Project setup

- [x] Project created with `bun run new-project`; names checked by `bun run init-project --check`.
- [x] SPEC approved by the user (2026-12-30).
- [x] PLAN approved by the user up to the decision gate (2026-12-31).
- [x] `src/project/config.ts`: disable `home`, `notes`, and `mcp`; `areas: 'combined'`.
- [x] Plugin `jadwal` with the whole schema of SPEC section 3 in its first migration, and a start page so `/app` and `/` answer.

The prototypes are reviewed in phase 2, after the gate: they are worth making only when the solver works.

Exit: the app starts with an empty RuangJadwal page, and the schema is applied. Tests: none from SPEC; the starter's own tests pass.

### 1. Rules and solver, without UI

In `src/features/jadwal/`, pure modules without storage or browser code.

- [x] `rules.ts`: the input types, H1 to H7 by clock time, the reasons with their messages, and the soft score of section 9.
- [x] A generator of schools that have a known solution (seeded, invented names), with size, fill, combined classes, several teachers, rooms, two bell patterns, and unavailable times as options.
- [x] `solver.ts`: place hardest first, then take out what is in the way and place it again; keep the best; locked and not chosen blocks stay; seeded; stops at a number of steps or when told.
- [x] Reasons for blocks not placed, counted over every possible place, and the single lesson that blocks one.
- [x] A benchmark script for the gate, in seconds, outside the test suite.

Exit: the solver fills generated schools, and its result is checked by `rules.ts` alone. Tests: TC-06, TC-07, TC-08, TC-09, TC-11, TC-12, TC-13, TC-14, TC-15.

### Decision gate

Go on only when 40 classes with 75% and with 90% of the periods filled are placed completely in 10 of 10 seeds, each within 60 seconds. Report the numbers to the user either way; without a pass, stop before any UI.

Measured on 2026-12-31 (Ryzen 5 3500X, one thread, `testing/bench.ts`), 40 classes and 10 seeds each:

| Periods filled | Teachers | Complete | Slowest seed |
|---|---|---|---|
| 75% | 70, teaching 52% of their free periods | 10 of 10 | 0.2 s |
| 90% | 80, teaching 55% | 10 of 10 | 0.4 s |
| 90% | 80, teaching 70% | 10 of 10 | 0.7 s |
| 90% | 80, teaching 78%, about half of them 80% or more | 10 of 10 | 10.4 s |

Not complete: 100% filled with teachers at 74% (1 seed, 25 s: 1,491 of 1,513 blocks). The gate is passed on generated schools; a real one has not been tried.

- [x] Result reported, and the user agrees to go on (2026-12-31).

### 2. Prototypes

- [x] Papan, Pelajaran, and Buat jadwal as HTML in `prototypes/` (`websiap-prototype`), in Indonesian, with invented names.
- [x] One guided page, tried by five invented schools (`REVIEW.md`); changes to SPEC made first (decisions 12 to 20).
- [x] The prototypes follow the new SPEC; faults of `REVIEW.md` gone.
- [x] Reviewed by the user (2026-12-31).

Exit: the user approved the guided page and the board. Tests: none.

### 3. Data

- [x] The schema of SPEC 3 as it is now, in a second migration, so local data stays.
- [x] `rules.ts` and `solver.ts`: fixed times (H8), `all_rooms`, lessons without teachers, sites and the time to change them (H9).
- [x] The guided page, steps 1 to 5, with terms and bell patterns.
- [x] Unavailable times grid.
- [x] Pelajaran khusus; Bagikan otomatis; Ganti guru; the calculation of teachers.
- [x] Import: pasting (`main`) and `.xlsx` (`usecase/ruangujian`, `xlsx-read.ts`).
- [x] First run, sample data, copy a term.

Exit: a school's data can be entered from nothing, or loaded as the sample. Tests: TC-02, TC-03, TC-04, TC-05, TC-27 to TC-32, TC-35.

### 4. Generate

- [x] Cek data, with links to where each problem is fixed.
- [x] The solver in a Web Worker (pattern from `usecase/silsilah`), progress, Berhenti, Coba lagi.
- [x] Step 6 of the guided page.
- [x] The result as a new draft; the list of drafts; reasons for blocks not placed.

Exit: the sample school gets a complete draft in the browser. Tests: TC-10, TC-16, TC-23, TC-33, TC-34.

### 5. Board

- [x] The board of all classes, read only, then the views of one class, teacher, and room.
- [x] Rekap guru.
- [x] Move and swap by choosing and by dragging, with every place coloured; tray, lock, undo.
- [x] Automatic save with `revision`; the server's own check; conflicts at the top.
- [x] Measure the board of 40 classes on a slow computer (CPU throttled in the browser).

Exit: a draft can be finished by hand, on a computer and on a phone. Tests: TC-17, TC-18, TC-19, TC-24.

### 6. Publish and share

- [x] Publish with the snapshot, archive, copy to a draft, compare two.
- [x] A subject or class that the published timetable has cannot be deleted; the published part of TC-19.
- [x] The public link, served from memory; the member's view.

Exit: a teacher opens the link on a phone and sees today. Tests: TC-01, TC-20, TC-21, TC-22.

### 7. Print and Excel

- [x] Print pages per class, teacher, room, and the large table (`usecase/ruangujian`, `app/print/`).
- [x] Excel export (`usecase/ruangujian`, `xlsx-write.ts`).

Exit: a published timetable goes to paper and to Excel. Tests: TC-25, TC-26.

### 8. Whole-app check

- [x] One flow in the browser from `/setup` to the printed page; backup and restore with the app's tables; rows read and written measured against the Free Plan.

Exit: every TC of SPEC has a passing test or a dated browser check in the log. Tests: none new.

### 9. Second version: subject rules

- [x] SPEC section 13, first in `rules.ts` and the solver, then in the UI. The user chose to build it before the first deploy.

Exit: each subject rule is followed by the solver and the board. Tests: TC-38, TC-39.

### Last. Release

- [ ] Tag a release only when the user asks (`websiap-release` skill).

## Later

- Different times between each pair of sites, if a school with three or more asks for it.

## Progress log

- 2026-12-30: project created; SPEC written and approved (user), `56a1b653c`.
- 2026-12-31: plan written; phases 0 and 1 up to the decision gate approved (user).
- 2026-12-31: phase 0 done: config, plugin `jadwal` with the whole schema, start pages.
- 2026-12-31: phase 1 done: `rules.ts`, `solver.ts`, the generator of schools, TC-06 to TC-09 and TC-11 to TC-15. The gate's numbers are above; browser check of the start page at 1280 and 360 px.
- 2026-12-31: gate passed (user). Prototypes of the three screens made, with the sample timetable from the real solver; checked in a browser at 1366 and 360 px.
- 2026-12-31: solver tested with a real, anonymised school (SPEC, open question 3): every lesson placed, no conflicts, also with the lessons without a teacher locked in place. The data, its numbers and anything made from it stay out of git. What it asks of SPEC is in `HANDOFF.md`.
- 2026-12-31: the user asked for one guided page instead of separate screens, with help such as how many teachers are needed. "Pelajaran" and "Buat jadwal" became steps of the new "Susun jadwal"; the board scrolls while a card is held near its edge. Checked in a browser: an empty school from the first step to a timetable on the board, the sample school, the board, 1366 and 360 px.
- 2026-12-31: prototypes tried by five workers as five invented schools; findings in [`REVIEW.md`](REVIEW.md). Two faults of the board fixed.
- 2026-12-31: SPEC extended with the findings, and the prototypes changed to follow it (three workers, then a review that fixed what the tests had missed: saving a subject no longer changes its fixed times or a lesson's own rooms, single periods of a day off can be opened, short teacher names are never the same). Checked in a browser at 1366 and 360 px: an empty school from the first step to the board, fixed times, class teachers, electives, replacing a teacher, comparing drafts.
- 2026-12-31: time to change site added as an option (user), in SPEC and the prototypes.
- 2026-12-31: prototypes approved (user). Phase 3 done: a second migration, one route that reads a term's whole state and one that runs a change, the guided page's steps 1 to 5, import, first run, sample, terms. TC-01 (admin data), TC-02 to TC-05, TC-06 for H8 and H9, TC-27 to TC-32, TC-35 have tests; the listing of new clashes in TC-29 waits for the board. Checked in a browser at 1366 and 360 px, from an empty school to a division of tasks, with an `.xlsx` import and a term copied and deleted.
- 2026-12-31: phase 4 done: `check.ts` (Cek data and what a timetable misses), drafts on the server, the three priorities as settings, the solver in a Web Worker, step 6 with the list of drafts. TC-10, TC-16, TC-33 have tests. Checked in a browser: TC-34 from an empty school to a draft at 1366 and 360 px; TC-23 with 40 classes and 960 blocks: all placed within a second, the page never stood still longer than 17 ms, Berhenti saved the best in 0.25 s; leaving during a run asks; a failed save can be repeated. The production build has the worker in its own file.
- 2026-12-31: the solver changed after a school that cannot fit was tried: blocks without any place kept others out (36 of 960 left over after 15 s, now 7, all of them impossible). Measured again: 90% with full teachers complete in 10 of 10. The sample's junior classes got one break instead of two: with sections of three periods and few single ones, empty periods could not be avoided.
- 2026-12-31: phase 5 done: `board.ts` (places, swapping, recap), `saveDraft` with a revision, and the page `/app/papan`. TC-17, TC-18, TC-29, and the draft part of TC-19 have tests; on generated schools nothing the board offers makes a conflict. Dragging has its own small code instead of `@dnd-kit` (SPEC 1, Reuse). TC-24 checked in a browser: by mouse and by keyboard at 1366 px, by tapping at 360 px; also a save without a network, a draft and data changed elsewhere, and leaving within two seconds. Production build with 40 classes and 960 cards: opens in 0.3 s and shows a choice or a move in 0.02 s; with the processor six times slower 1.8 s and at most 0.2 s.
- 2026-12-31: phase 6 done: `publishDraft` with a copy of the data, the page `/app/jadwal` (published, drafts, archive, comparing), published timetables on the board to look at, and `/j/<code>`. TC-01, TC-19 to TC-22 have tests. Checked in a browser at 1366 and 360 px: publishing with blocks missing and with a clash, the archive back to a draft, the link off, on, and renewed, a member, dark mode; the board's checks of phase 5 again. Production build with 40 classes: the public page is 9 kB compressed besides scripts and styles, 34 ms on the server for the first visit and about 11 ms after it, and opens in 0.6 s on a phone with the processor six times slower.
- 2026-12-31: phase 7 done: the page `/app/jadwal/cetak` (one A4 page per class, teacher, or room; a large table of all classes with a page of codes) and an Excel file made in the browser, both from the board, the list of timetables, and the dialog after publishing. TC-26 has tests. TC-25 checked by printing to PDF and counting: 6 classes give 6 pages and 40 classes 40, also with 20 periods a day, and nothing is cut off; the large table of 40 classes takes 6 pages and one of codes. Checked in a browser at 1366 and 360 px, also a draft with blocks missing, without colour, and in dark mode. The Excel files were read back as XML, not opened in Excel itself.
- 2026-12-31: phase 8 done. One flow on two empty production builds, at 1366 and 360 px: `/setup`, first run without the sample, the six steps with an `.xlsx` import, generating (TC-34), a second term, publishing with lessons without a teacher, the public link on a phone, printing (pages counted, TC-25), Excel, and a backup. The backups were loaded into `sqlite3` without errors and had the same data, also one of 40 classes from before the third migration; TC-36 does it in tests. Measured with 40 classes: opening a page and every save of the board read 6,480 rows, so about 770 of them would have used up the Free Plan's day. The lessons of a term are now kept in one row (third migration): 520 rows, about 9,500 a day (TC-37). Copying a term writes 6,300 rows of 100,000. On a computer, saving the board of 40 classes takes 10 to 16 ms of calculation; Cloudflare's documentation gives a Durable Object 30 s. `spec-interactive.html` taken out: the app replaces it.
- 2026-12-31: phase 9 done: five kinds of rules of the school (fourth migration, `jadwal_rules`), each "Harus" or "Sebisanya", in `rules.ts`, the solver, Cek data, the board, and step 6. TC-38 and TC-39 have tests. New priority "Jumlah jam kelas merata tiap hari", from the finding of phase 8. Measured with 40 classes, 90% full: about 30 rules at once are complete in 6 of 6 schools within 9 seconds, 0.3 to 1 second without rules, no conflicts. The new priority halves the uneven days of classes that are 50 to 80% full (for example 484 to 226) and costs them some empty periods (24 to 45 a week in 40 classes); an admin can set it to Abaikan. Checked in a browser at 1366 and 360 px: adding, changing, and deleting rules, a rule that is there already, generating, Cek data to the rules, moving two lessons together and undoing it, and a timetable published before this phase.
- 2026-12-31: first deploy (user), as a trial: Worker `ruangjadwal` on the user's account, `workers.dev` address. Checked from outside: `/setup` opens without errors, `/login` leads there, the admin API answers 401 and an unknown public link 404. The admin account is for the user to make.
- 2026-12-31: the user published twice on the trial, with the sample school (6 classes). Cloudflare's numbers: no errors, half of the requests done within 0.04 s; a few requests used 12 to 17 ms of CPU, above the 10 ms of the Free Plan, and were not refused. The public page opens in 0.2 to 0.3 s, without errors at 360 and 1366 px. The rows in Cloudflare's analytics are samples and far too low (about 20 written): use TC-37 for rows, the analytics for errors and CPU. Not seen yet on Cloudflare: a real school of 40 classes.
- 2026-12-31: six sample schools instead of one (user), and a button to load another one later: SD, SMP in two shifts, SMA with electives, SMK, SMP with SMA, pesantren. TC-40 has tests; with six seeds each, every lesson of every school gets a place, and 34 of 36 timetables have no empty period for a class within 60,000 steps. Checked in a browser at 1366 and 360 px, on a production build: the first run, three samples made into timetables, one published and replaced, emptying, and loading one into the empty school; the whole flow of phase 8 again. Deployed by the user.
- 2026-12-31: publishing asks for the name of the timetable, filled in already (user, chosen from three options); TC-41. Guests do not see the name. Checked in a browser at 1366 and 360 px.
- 2027-01-01: release 0.1.0 prepared (user asked for the first release): catalog entry, release notes, and the installer package built from this commit.
