# Project notes: RuangUjian

Rules for agents working on `ruangujian`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/ruangujian/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/ruangujian/SPEC.md`: what the app does. It wins over the prototypes and `spec-interactive.html`.
4. `docs/ruangujian/PLAN.md`: build order, step status, and the log.

## Reference product

Feature ideas follow Extraordinary CBT by shellrean. Behaviour only: never its code, text, images, or name in the product.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `participant` | Siswa / Peserta | Somebody who takes exams. Not a starter account |
| `group` | Kelas / Kelompok / Grup | A set of participants |
| `bank` | Bank soal | A teacher's collection of questions |
| `passage` | Bacaan | A text shared by several questions |
| `question` | Soal | One question in a bank; an exam holds its own copy (`exam question`) |
| `exam` | Ujian | A frozen set of questions with its rules |
| `session` | Sesi | When, where, and for whom an exam is open. Not a login: that is `login` |
| `attempt` | Pengerjaan | One participant's try at an exam, one row with all answers |
| `proctor` | Pengawas | A staff account named on a session |
| `violation` | Pelanggaran | Leaving the exam page |
| `file` | Gambar / Audio | An image or audio clip in R2 (`FILES`). Audio is part of a question, not a question type |
| `token` | Token | The word a proctor reads out to start; the link's `code` is something else |

The words for participant, group, subject, and teacher depend on the kind of institution (SPEC 4): take them from one function, never write "Siswa" in a component.

## Project rules

- The project's code lives in its own plugins under `src/features/`; `Db` methods, migrations, and tables start with the plugin's name.
- Access is resolved inside the Durable Object (`server.ts`); a record the user may not see answers 404.
- One plugin, `ujian`. Autosave writes one row: never index a column it changes, and never store answers one per row (SPEC 14).
- Nothing sent to a participant holds a key or explanation before release (SPEC 2, 11).
- A rule that reads then writes runs inside one `write(...)`, with no `await` between the check and the write.
- Prototypes (`docs/ruangujian/prototypes/`) and `spec-interactive.html` are in Indonesian, like the UI. They show intent; they are not the source of truth.
- Rewrite `docs/ruangujian/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Starter changes arrive through `bun run sync-upstream` (or by themselves: a weekly pull request in the project's own repository, an automatic merge on a pushed `usecase/*` branch); never edit a starter file except those `AGENTS.md` allows.
- Serve the prototypes with `python3 -m http.server -d docs/ruangujian/prototypes 8080`.
