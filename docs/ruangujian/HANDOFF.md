# Handoff: RuangUjian

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/ruangujian`, in the worktree `../websiap-starterkit-ruangujian`. **Not pushed**: the starter's repository is public, so push only when the user agrees.
- Current goal: the user reviews the prototypes (PLAN phase 0). SPEC was approved on 2026-12-25. No app code yet.
- Uncommitted or half-done: none. The review goes on; the user asked for a way to group questions or banks (tags) and to switch one off without deleting it, not yet decided or in SPEC.
- Checks: `init-project --check`, `check`, and `test` passed when the project was made (758 tests); only documents changed since.

## Next

1. The user's remarks on the prototypes; change SPEC first when a remark changes a rule. Then tick "Prototypes reviewed" in `PLAN.md`.
2. To settle in the review:
   - SPEC section 4 says the sample bank has 6 questions; the prototype's has 11, one or more of each type.
   - SPEC section 8 does not name the saved state between two sends. The prototype shows "Tersimpan di perangkat" (kept on the device) and "Tersimpan" (sent).
3. `PLAN.md` (`websiap-plan`); it is still the template.

## What exists

- Documents only. `phases/` still holds the template's example.
- `prototypes/`: `ujian.html` (participant; `?tautan` for the open link), `app-pengawasan.html`, `app-ujian.html` (the sessions of one exam), `app-soal.html` (editor in a sheet, and text import), `awal.html` (first run). `assets/data.js` holds the seed and the rules, `assets/soal.js` draws a question for the exam and for the editor's preview.
- Not in the prototypes: reading `.docx`/`.xlsx`, the refusal of a second device, full screen, shuffling, the countdown before a session, the list of exams with an exam's questions and settings, results.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- The exam and monitoring pages talk to each other between two tabs of one browser (`localStorage`). The prototype sends answers after 3 seconds instead of 60.
- Prototypes: `python3 -m http.server -d docs/ruangujian/prototypes 8080`.
- SPEC names what to copy from other `usecase/*` branches (section 1, Reuse); read those files with `git show origin/usecase/<name>:<path>`.
- R2 is a new binding: `FILES`, bucket `ruangujian-files` in `wrangler.jsonc`, its type in `src/project/env.d.ts`. Added in the build, not yet there.
- Risky parts, to prove early: one row per save (TC-23), no key in any response (TC-18), 300 participants (TC-37).
