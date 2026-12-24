# Handoff: RuangUjian

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/ruangujian`, in the worktree `../websiap-starterkit-ruangujian`. Pushed to `origin` (public) with the user's consent on 2026-12-25.
- Current goal: the whole app, phase after phase (user). Phases 1 to 3 are done; nothing of the build is pushed.
- Uncommitted or half-done: none. The user is away; decisions taken for them are listed in `PLAN.md` ("Decisions while the user was away") and in SPEC 15.
- Checks: `init-project --check`, `check`, and `test` pass (2026-12-25).

## Next

1. `PLAN.md`, phase 4, step 1: participants and groups, then exams and sessions.
2. Phase 5: never poll `home()` (it counts attempts per session), and write down here how many rows monitoring reads per hour for 300 participants (review of phase 2).

## What exists

- `src/features/ujian/`: pure rules (`contract`, `kinds`, `question`, `grade`, `paper`, `clock`), the database side (`schema`, `access`, `participants`, `banks`, `exams`, `sessions`, `attempts`, `setup` with `sample`, `files`, `jobs` for the alarm and the nightly sweep), `file-store.ts` (R2, in the Worker), `http.ts` for the thin routes, `testing.ts` (sample questions and a participant's browser for tests).
- Staff pages in `app/`: `Home` (sessions), `Wizard`, and `bank/` (banks, one bank, `Editor` with `Fields` per type, passages, `upload.ts` that shrinks images); `words.ts` gives the institution's words and clock.
- Participant's pages in `app/exam/`: one small bundle (`entry.tsx`) for `/`, `/u/<code>`, and `/kerjakan`; `use-attempt.ts` holds saving, `kept.ts` the copy on the device. `app/question/` draws a question for them and for the editor's preview; `clips.ts` plays audio.
- API: participants under `/api/ujian/p/` (public, own cookies), staff under `/api/ujian/`.
- `scripts/ujian-load.ts`: 300 participants against `bun run dev` (TC-37). It leaves its bank, exam, and participants ("Uji beban …") in the local data.
- `prototypes/`: `ujian.html` (participant; `?tautan` for the open link), `app-pengawasan.html`, `app-ujian.html` (exams; `?ujian=1` for one, with questions, settings, sessions), `app-soal.html` (banks; `?bank=2` for one, with tags, the on/off switch, the editor in a sheet, and text import), `awal.html` (first run). `assets/data.js` holds the seed and the rules, `assets/soal.js` draws a question for the exam and for the editor's preview.
- Not in the prototypes: reading `.docx`/`.xlsx`, the refusal of a second device, full screen, shuffling, the countdown before a session, the lists of participants and groups, results, item analysis, printing, AI.

## Good to know

- Files are served per place, so access is checked where they are used: `/api/ujian/banks/<id>/files/<file>`, `/api/ujian/exams/<id>/files/<file>`, `/api/ujian/p/attempts/<id>/files/<file>`; the page sets the base with the `FileUrl` context.
- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- The exam and monitoring pages talk to each other between two tabs of one browser (`localStorage`). The prototype sends answers after 3 seconds instead of 60.
- Prototypes: `python3 -m http.server -d docs/ruangujian/prototypes 8080`.
- SPEC names what to copy from other `usecase/*` branches (section 1, Reuse); read those files with `git show origin/usecase/<name>:<path>`.
- Dev port 5320: `bun run dev --port 5320 --strictPort`.
- The exam's questions are cached in Durable Object memory (`paperOf` in `exams.ts`); every write to an exam calls `forgetPaper`.
- Not proven: a real phone (Chromium at phone size was used), an iPhone's audio, and response times on Cloudflare itself (the load script ran against the dev server on a busy computer).
