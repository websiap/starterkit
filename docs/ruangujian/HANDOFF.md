# Handoff: RuangUjian

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/ruangujian`, in the worktree `../websiap-starterkit-ruangujian`. Pushed to `origin` (public) with the user's consent on 2026-12-25.
- Current goal: the whole app, phase after phase (user). Phases 1 to 9 are done; nothing of the build is pushed.
- Uncommitted or half-done: none. The user is away; decisions taken for them are listed in `PLAN.md` ("Decisions while the user was away") and in SPEC 15.
- Checks: `init-project --check`, `check`, and `test` pass (2026-12-25).

## Next

1. `PLAN.md`, phase 10, step 1: the whole-app check.
2. Never poll `home()` (it counts attempts per session).
3. Phase 10: also `PASANG.md` in this folder (plain Indonesian guide for a school's admin: install, the R2 bucket and that Cloudflare asks for a payment method for it, that the app works without it, a first exam from start to finish, exam day, what version 1 does not do), and `src/project/installer.json` with a title and description.

## What exists

- `src/features/ujian/`: pure rules (`contract`, `kinds`, `question`, `grade`, `paper`, `clock`), the database side (`schema`, `access`, `participants`, `banks`, `exams`, `sessions`, `schedule` (sessions as their exam's owner manages them), `attempts`, `setup` with `sample`, `import-text`, `import-sheet`, `docx-read` with `xml` (questions from text, Excel, and Word, all without a DOM, so tests run them), `release` (what a participant may see of a result, and the ranking), `results` (what the exam's owner sees and changes), `stats` (best try, places, figures), `analysis` (item analysis), `ai` (what AI help may read) with `ai-ask` (prompts and the call, in the Worker), `live` (sockets) and `monitor` (what proctors see and do), `files`, `jobs` for the alarm and the nightly sweep), `file-store.ts` (R2, in the Worker), `http.ts` for the thin routes, `testing.ts` (sample questions and a participant's browser for tests).
- Staff pages in `app/`: `Home` (sessions), `Wizard`, and `bank/` (banks, one bank, `Editor` with `Fields` per type, passages, `upload.ts` that shrinks images), `people/` (participants, groups, import; `xlsx-read.ts`), `exams/` (list, one exam with `Questions`, `Picker`, `Settings`, `Sessions`, `SessionForm`); `watch/` (monitoring); `results/` (the tab Hasil, essays, one person, a question with its key and `KeyForm`, the spreadsheet: `recap.ts` and `xlsx-write.ts`; `Analysis`); `print/` (`Paper` around each print page: cards, attendance list, recap); `socket.ts` is the one socket client, also for the exam page; `words.ts` gives the institution's words and clock.
- Participant's pages in `app/exam/`: one small bundle (`entry.tsx`) for `/`, `/u/<code>`, and `/kerjakan`; `use-attempt.ts` holds saving, `kept.ts` the copy on the device. `app/question/` draws a question for them and for the editor's preview; `clips.ts` plays audio.
- API: participants under `/api/ujian/p/` (public, own cookies), staff under `/api/ujian/`.
- `scripts/ujian-load.ts`: 300 participants against `bun run dev` (TC-37). It leaves its bank, exam, and participants ("Uji beban …") in the local data.
- `prototypes/`: `ujian.html` (participant; `?tautan` for the open link), `app-pengawasan.html`, `app-ujian.html` (exams; `?ujian=1` for one, with questions, settings, sessions), `app-soal.html` (banks; `?bank=2` for one, with tags, the on/off switch, the editor in a sheet, and text import), `awal.html` (first run). `assets/data.js` holds the seed and the rules, `assets/soal.js` draws a question for the exam and for the editor's preview.
- Not in the prototypes: reading `.docx`/`.xlsx`, the refusal of a second device, full screen, shuffling, the countdown before a session, the lists of participants and groups, results, item analysis, printing, AI.

## Good to know

- AI help was never tried with a real provider: tests replace `fetch`, the browser check replaced this app's own answers. An admin's first use is the first real call.
- Printing: what goes on paper is a copy at the end of `<body>` (`print/Paper.tsx`), and the app itself is hidden on paper. Check a change with `page.pdf()` in Playwright, not only on the screen.
- Files are served per place, so access is checked where they are used: `/api/ujian/banks/<id>/files/<file>`, `/api/ujian/exams/<id>/files/<file>`, `/api/ujian/p/attempts/<id>/files/<file>`; the page sets the base with the `FileUrl` context.
- A restored backup can bring back the record of a file whose object the nightly sweep already removed. That image is gone; the page says "Gambar tidak bisa dimuat". `PASANG.md` should say it too.
- Rows read while 300 participants work for an hour (limit: 5 million a day): a save reads 5 and comes once a minute at most, so 90,000. Opening the monitoring page reads about 315 for an open session and up to 1,300 for a registered one, and is read again only after a proctor's action or a lost connection; an open page adds about 600 an hour to check that the proctor may still watch. A change that is pushed reads nothing: the write that caused it has the record. In all about 100,000 an hour.
- A write tells the sockets with `note` (`live.ts`); the event is only made when somebody listens, after the write. The alarm calls `flush` itself.
- Import: a Word file becomes the text in the box, so the teacher corrects the text; a sheet becomes a list, corrected in the editor (`keep`). AI writes the import text too (`bank/Write.tsx`).
- `question/Review.tsx` draws a question with its key, for participants after the release and for staff. Links: `/app/ujian/<id>?bagian=soal&soal=<question>` opens one question, with `&kunci=1` the form that corrects its key.
- The ranking is kept in memory (`release.ts`); whatever changes a score calls `forgetRanking`. Grading an essay does not make the page read everything again; it does so when the sheet closes.
- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- The exam and monitoring pages talk to each other between two tabs of one browser (`localStorage`). The prototype sends answers after 3 seconds instead of 60.
- Prototypes: `python3 -m http.server -d docs/ruangujian/prototypes 8080`.
- SPEC names what to copy from other `usecase/*` branches (section 1, Reuse); read those files with `git show origin/usecase/<name>:<path>`.
- Dev port 5320: `bun run dev --port 5320 --strictPort`.
- The exam's questions are cached in Durable Object memory (`paperOf` in `exams.ts`); every write to an exam calls `forgetPaper`.
- Not proven: a real phone (Chromium at phone size was used), an iPhone's audio, and response times on Cloudflare itself (the load script ran against the dev server on a busy computer).
