# Project notes: RuangJadwal

Rules for agents working on `ruangjadwal`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/ruangjadwal/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/ruangjadwal/SPEC.md`: what the app does. It wins over the prototypes and `spec-interactive.html`.
4. `docs/ruangjadwal/PLAN.md`: build order, step status, and the log.

## Reference product

aSc Timetables, for the way of working only (cards, a grid of unavailable times, check, generate, board): never its code, text, or images. The timetable workspace in the Absensi Santri repository is a source of rules and test cases; do not copy its solver or panels.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `term` | Semester | A period with its own lessons and drafts; one is active |
| `bell` | Pola jam | The lesson times of each day; every class uses one |
| `period` | Jam ke-n | One numbered lesson period of a day in a bell pattern |
| `teacher`, `class`, `subject`, `room` | Guru, Kelas, Mapel, Ruang | Master data, shared by all terms |
| `times`, `mark` | Waktu kosong | When something cannot (`no`) or should rather not (`avoid`) have a lesson |
| `lesson` | Pelajaran | A subject for one or more classes by one or more teachers, in blocks |
| `block` | Blok | Consecutive periods of a lesson on one day; the unit that is placed |
| `placement` | Tempat | A block with its day, first period, and room |
| `draft` | Draf | A set of placements; `published` is the timetable in effect |
| `conflict` | Bentrok | A placement that breaks a hard rule (SPEC section 8) |

## Project rules

- The project's code lives in its own plugins under `src/features/`; `Db` methods, migrations, and tables start with the plugin's name.
- Access is resolved inside the Durable Object (`server.ts`); a record the user may not see answers 404.
- The rules of the timetable are only in `rules.ts` (pure, no storage or browser code). The solver, the board, and the server import it; never repeat a rule elsewhere.
- Compare lessons by clock time, never by period number: bell patterns differ.
- An option is shown in the UI only when the solver follows it.
- The solver runs in a Web Worker in the browser, never in the Worker or the Durable Object.
- Never commit real names of teachers or students; test data is generated.
- A rule that reads then writes runs inside one `write(...)`, with no `await` between the check and the write.
- Prototypes (`docs/ruangjadwal/prototypes/`) and `spec-interactive.html` are in Indonesian, like the UI. They show intent; they are not the source of truth.
- Rewrite `docs/ruangjadwal/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Starter changes arrive through `bun run sync-upstream` (or by themselves: a weekly pull request in the project's own repository, an automatic merge on a pushed `usecase/*` branch); never edit a starter file except those `AGENTS.md` allows.
- Serve the prototypes with `python3 -m http.server -d docs/ruangjadwal/prototypes 8080`.
