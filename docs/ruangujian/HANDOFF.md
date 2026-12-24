# Handoff: RuangUjian

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/ruangujian`, in the worktree `../websiap-starterkit-ruangujian`. Pushed to `origin` (public) with the user's consent on 2026-12-25.
- Current goal: phase 1 of the plan (the exam engine). SPEC was approved and the prototypes reviewed by the user on 2026-12-25. No app code committed yet.
- Uncommitted or half-done: none. The user is away; decisions taken for them are listed in `PLAN.md` ("Decisions while the user was away") and in SPEC 15.
- Checks: `init-project --check`, `check`, and `test` pass (2026-12-25).

## Next

1. `PLAN.md`, phase 1, step 1: the project config, the R2 binding, and the plugin `ujian` with its schema.

## What exists

- Documents only.
- `prototypes/`: `ujian.html` (participant; `?tautan` for the open link), `app-pengawasan.html`, `app-ujian.html` (exams; `?ujian=1` for one, with questions, settings, sessions), `app-soal.html` (banks; `?bank=2` for one, with tags, the on/off switch, the editor in a sheet, and text import), `awal.html` (first run). `assets/data.js` holds the seed and the rules, `assets/soal.js` draws a question for the exam and for the editor's preview.
- Not in the prototypes: reading `.docx`/`.xlsx`, the refusal of a second device, full screen, shuffling, the countdown before a session, the lists of participants and groups, results, item analysis, printing, AI.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- The exam and monitoring pages talk to each other between two tabs of one browser (`localStorage`). The prototype sends answers after 3 seconds instead of 60.
- Prototypes: `python3 -m http.server -d docs/ruangujian/prototypes 8080`.
- SPEC names what to copy from other `usecase/*` branches (section 1, Reuse); read those files with `git show origin/usecase/<name>:<path>`.
- R2 is a new binding: `FILES`, bucket `ruangujian-files` in `wrangler.jsonc`, its type in `src/project/env.d.ts`. Added in the build, not yet there.
- Risky parts, to prove early: one row per save (TC-23), no key in any response (TC-18), 300 participants (TC-37).
