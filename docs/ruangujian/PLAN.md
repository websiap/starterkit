# RuangUjian: build plan

Status: all phases built, not released (2026-12-25). Requirements: [`SPEC.md`](SPEC.md); screens: [`prototypes/`](prototypes/index.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Work on the branch `usecase/ruangujian` in its own worktree; commit there, never merge it into the starter's `main`. Take starter changes with `bun run sync-upstream`.
- One plugin, `src/features/ujian/`; `Db` methods, tables, and migrations start with `ujian`. Access is resolved in the Durable Object.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`.
- A phase ends with `bun run check`, `bun run test`, `bun run init-project --check`, and a browser check of each of its screens at desktop width and at 360 px (dev port 5320, local account `admin` / `Password123!@#`). Do not reset local data.
- A TC belongs to one phase, the one that closes it. Rules of access (404 for somebody else's record) are tested in every phase that adds a route, not only where TC-02 is closed.
- A decision taken without the user is marked "chosen while the user was away" with its date, here or in SPEC, and named in the handoff until the user has seen it.
- Rewrite `HANDOFF.md` at the end of every session.

## Why this order

The three things that could sink the design come first and are proved without a screen: a save that writes one row (TC-23), a paper that gives away no key (TC-18), and 300 participants at once (TC-37). The second phase already gives a usable app: the wizard loads a sample, and somebody can take that exam on a phone. After that, each phase replaces a part of the sample by something the teacher makes.

| Phase | Gives | Closes |
|---|---|---|
| 1 Exam engine | The rules and the save path, proved by tests and a load script | TC-08, 16, 17, 18, 19, 20, 21, 22, 23, 24, 29, 37, 41 |
| 2 First usable app | Wizard, sample, the participant's pages | TC-01, 05, 35 |
| 3 Question banks and files | Banks, editor, tags, passages, images, audio | TC-10, 38, 39, 40, 42, 43, 44, 45 |
| 4 Participants, exams, sessions | Everything a school needs to hold its own exam | TC-04, 06, 07, 11, 13, 14, 15, 46 |
| 5 Monitoring | Live screen, violations, lock, proctor actions | TC-03, 25, 26, 27, 28 |
| 6 Grading and results | Essays, release, ranking, key correction, Excel | TC-02, 12, 30, 31 |
| 7 Question import | Word, Excel, pasted text | TC-09 |
| 8 Item analysis and printing | Analysis, cards, attendance list, recap | TC-32, 36 |
| 9 AI help | Questions from a text, suggested essay scores | TC-33 |
| 10 Whole-app check | Backup, a full run in the browser, sizes | TC-34 |

## Phases

### 0. Project setup

- [x] Project created with `bun run new-project`; names checked by `bun run init-project --check`.
- [x] SPEC approved by the user (2026-12-25).
- [x] Prototypes for the main screens reviewed by the user (2026-12-25).
- [x] Starter plugins the app does not need disabled in `src/project/config.ts` (`home`, `notes`, `mcp`), with phase 1.

Exit: SPEC approved, prototypes reviewed.

### 1. Exam engine

Server only. Starts with the whole schema, so later phases add no migration for what SPEC 3 already names.

- [x] Project config (disabled plugins, combined areas, `address: 'kamu'`), the R2 binding `FILES`, plugin `ujian` with `ujian_0001_schema`.
- [x] Pure rules, no database: question content per type (`question.ts`), grading (`grade.ts`), the order for one attempt, what a participant is sent, and turning their answers back (`paper.ts`), the clock (`clock.ts`).
- [x] Bank, exam, and session records with just enough rules to publish and open a session; participant login (number and PIN, wrong-PIN counter as `reserveAttemptKeys` in the starter's auth does it, open link).
- [x] Attempts: start, read, save, submit; the alarm that submits what nobody submitted.
- [x] `scripts/ujian-load.ts`: 300 participants against `bun run dev`, with its totals beside SPEC 14's numbers.

Exit: the script runs a whole session of 300 with no failed save, inside the budget. Tests: TC-08, TC-16, TC-17, TC-18, TC-19, TC-20, TC-21, TC-22, TC-23, TC-24, TC-29, TC-37, TC-41.

### 2. First usable app

- [x] Settings (`ujian.kind`, city, timezone), the words of SPEC 4 from one function, the wizard on `/app`, the waiting note for other staff. Copy the shape of `usecase/resto` `app/SetupWizard.tsx`.
- [x] The sample (one bank with every type, one exam, one open session) and deleting it in one click.
- [x] `QuestionView` and `RichText` (Markdown without HTML, KaTeX loaded on demand), shared by the exam page and, later, the editor.
- [x] `/`, `/u/<code>`, `/kerjakan`: enter, sessions, confirm, work, submit, done; answers on the device at once and on the server once a minute.

Exit: an admin finishes the wizard, loads the sample, opens its link on a phone, and submits, also after losing the connection. Tests: TC-01, TC-05, TC-35 (browser).

### 3. Question banks and files

- [x] Files in R2: type read from the bytes, removal when the record is refused (`usecase/bukuwarga` `file-store.ts`), access per attempt, ranges for audio (`usecase/mizwala` `media-http.ts`), the daily sweep in the plugin's alarm.
- [x] Banks: list by subject, share, copy, switch off, delete.
- [x] One bank: search, tags, order, several at once, passages.
- [x] The editor in a sheet with a live preview, for the nine types; images shrunk in the browser; audio with its limit.
- [x] The audio player and the passage panel on the exam page.

Exit: a teacher builds a bank with every type, pictures, and a clip. Tests: TC-10, TC-38, TC-39, TC-40, TC-42 (browser), TC-43, TC-44, TC-45.

### 4. Participants, exams, sessions

- [x] Participants and groups: list, form, new PIN, moving, deactivating, deleting; import from `.xlsx` or pasted cells with a preview (`usecase/bukuwarga` `app/xlsx-read.ts`, `app/HouseImport.tsx`).
- [x] Exams: list, questions with the picker and "Ambil acak", settings, publish and back to draft, archive, delete.
- [x] Sessions: the sheet with its notes, readiness, "Kenapa tidak muncul?", makeup, close; the warning for a day with more than 600 participants.

Exit: a school holds an exam with its own participants, questions, and schedule. Tests: TC-04, TC-06, TC-07, TC-11, TC-13, TC-14, TC-15, TC-46.

### 5. Monitoring

- [x] Sockets for staff and participants, changes sent from `afterWrite` (`usecase/ruangtim` `realtime.ts`).
- [x] The monitoring screen and the proctor's actions with the session's log.
- [x] Violations, full screen, lock, pause, message, and device reset on the exam page.

Exit: a proctor follows a session and every action shows on the participant's phone at once. Tests: TC-03, TC-25, TC-26, TC-27, TC-28.

### 6. Grading and results

- [x] Grading essays question by question, names hidden.
- [x] Results per exam and per participant, statistics, release and withdrawal, ranking, the participant's result page.
- [x] Correcting a key in a published exam.
- [x] Excel: recap, points, answers (`usecase/bukuwarga` `app/xlsx-write.ts`).

Exit: from the last submit to announced results without leaving the app. Tests: TC-02, TC-12, TC-30, TC-31.

### 7. Question import

- [x] The text parser, `.docx` (text, pictures, equation warning), the Excel template and reader.
- [x] The import page with its preview.

Exit: a Word file of 40 questions becomes a bank after a look at the preview. Tests: TC-09.

### 8. Item analysis and printing

- [x] Item analysis on the results page.
- [x] Print pages: cards with a QR code, attendance list, recap.

Exit: a teacher sees which questions to repair, and a school prints what it needs in the room. Tests: TC-32, TC-36 (browser).

### 9. AI help

- [x] Settings (provider, model, encrypted key) and the client (`usecase/sapabot` `agent/client.ts`, without tools and tiers).
- [x] Questions from a text into the import preview; suggested essay scores.

Exit: with a key the buttons show and only suggest; without one nothing shows. Tests: TC-33.

### 10. Whole-app check

- [x] Backup and restore with banks, files, and attempts; the note on the Backup page.
- [x] A run through the whole app in the browser as admin, teacher, proctor, and participant, desktop and 360 px; the load script again.
- [x] `src/project/installer.json` (title, description) and the project's part of `README.md`.

Exit: every TC in SPEC 16 is proved or named in the handoff as not proven. Tests: TC-34.

### Last. Release

- [ ] Tag a release only when the user asks (`websiap-release` skill). Needs an R2 bucket, so a payment method at Cloudflare (SPEC decision 7).

## Later

- What SPEC 1 lists as out of scope.

## Decisions while the user was away

Chosen by the agent on 2026-12-25, for the user to confirm or change. Those that touch what the app does are in SPEC 15.

- **Every session has a link code**, also one for registered participants; the participant's pages name a session by it, never by its id.
- **A device is a browser with its own cookie** (`perangkat`, unreadable for scripts). On a shared computer an open link allows a new attempt after the last one was submitted; tries are counted only for registered participants.
- **Wrong PINs are also counted for numbers that do not exist**, so the answer does not tell which numbers do.
- **Ordering items and the right side of a matching question are always shuffled**, also when the exam does not shuffle options: their own order is the key. The order somebody sees may by chance be the right one; it is not avoided, because that would give away the key of two items. The page has "Urutan ini sudah benar".
- **An empty essay scores 0 at once**; only one with text waits for a teacher.
- **Saves are accepted while a session is paused** (the page sends its last changes when it hears of the pause); submitting is not.
- **The device's cookie and the login are both needed** to go on with a registered attempt.
- **The sample's session stays open for a week and allows 10 tries**, so an admin can try it again.
- **The result page after submitting comes with phase 6**; until then the last page says that the committee announces the score, also for the sample.
- **A bank's owner sees the titles of their own drafts that use a question; drafts of other teachers are only counted** ("2 ujian pengajar lain"), because another teacher's exam answers 404.
- **A bank holds at most 1,000 questions.**
- **Essays share the size of one save** (512 KB is what the API takes): 20,000 characters each up to 8 essays, less with more. An exam whose answers cannot fit is refused on publishing.
- **The exam page fetches all images and clips right after it opens**, one after another, so a connection lost later hides no question.
- **A limited clip plays on while the participant reads the next question**, waits while the session is paused, and only one clip plays at a time.
- **Files that nothing mentions are removed at 03.00 WIB**, by the alarm, while the app has files.
- **Without R2 the app works without images and audio**: the buttons are hidden and the editor says why.
- **The menu says "Peserta"** for every kind of institution, because a menu label is fixed; the page itself uses the institution's word.
- **The participant list uses the starter's table**, 20 rows by default with 50 as a choice, instead of a fixed 50.
- **Tries, the makeup list, and "tidak ikut" look at the whole exam**: somebody who took it in another session, or waits for one, is not absent. A deactivated participant is not expected.
- **A finished session does not change any more**; a makeup session takes its place. A running one keeps its start, its way in, and everybody who is working.
- **A session with attempts cannot be deleted**, only closed; its results go only with the whole exam.
- **An exam is archived only when no session runs or waits.** Archiving hides its link.
- **The day's warning counts an open session as full** (its "paling banyak"), because nobody knows how many will come.
- **A new session asks for a token by default.**
- **Only the exam's owner and admins close a session**; a named proctor can pause it and submit for one participant.
- **Loading the page again is not a violation**, also when the browser reports the page as hidden while it loads. A violation the server did not hear of (no connection) is sent with the next save.
- **After a reload or after leaving full screen the questions are covered** until the participant turns full screen on again; the time keeps running. Browsers without full screen for pages (iPhones) skip this.
- **A reset of a registered participant ends all their logins.** The code for an open link is typed under "Pindah dari perangkat lain"; ten wrong codes in a session wait 15 minutes, and a new reset starts the count again.
- **A message reaches only pages that are open**; the proctor is told how many. It is not kept for later.
- **"Terputus" means no open connection, or none heard for 110 seconds** (the page pings every 45).
- **A corrected multiple-choice question may have more than one right option**, for a question that turned out to have two good answers. The bank's question does not change with it.
- **Answers and explanations also wait while somebody still works in another session** with time a proctor added after its end.
- **"Umumkan" is only for exams whose results are released by hand**; the other two modes release by themselves, and changing the setting to "by hand" hides them again.
- **The ranking shows names and places, not the scores of others**, and says when it may still change. Without an account every attempt is somebody.
- **A rubric is never shown to participants**, also not with released answers.
- **Points for an essay that was worth more are lowered to the new maximum** when its points are corrected.
- **An open link shows the results again after its session is over**, on the browser that handed the exam in.
- **Every grade for an essay is saved when it is typed or tapped**; there is no save button.
- **A Word file becomes text in the box beside the preview**, and is corrected there; questions from Excel are corrected in the editor. Bold and italics from Word are not kept; powers and indices are (x², H₂O).
- **Automatic numbers and letters of Word are read**, also options that stand beside each other between tabs.
- **`Kunci jawaban:`, `Jawaban:`, `Skor:`, and `Bobot:` are understood too**, and a key may be the text of the option. A fraction such as 1/2 is one answer, not two.
- **A picture or symbol of Word that cannot be read marks its question**, as an equation does, so nothing disappears silently.
- **Without R2, questions with pictures are refused in the preview** until the mark is taken out; the others can be imported.
- **Item analysis works with rounded figures**, so the label always fits the number beside it. Unused options are marked from 30 attempts, "answered right by under 10%" from 10, and right means full points; for an essay the average counts, because full points are rare.
- **"Daya beda" uses attempts with a complete score**: with ungraded essays it says "Menunggu koreksi uraian".
- **Cards are printed for everybody, one group, or people picked in the list**; the inactive get none. Whoever may watch a session may print its attendance list; for an open session nobody has entered yet, it has 25 empty rows.
- **The recap starts a new page for each group**, sorted by name, with those who did not take part, the average, and a place for the exam owner's signature.
- **AI writes questions as import text**, not as a list, so the teacher corrects them in the same box; that is why it offers five types. They are added below what the box already holds.
- **AI has a switch of its own** ("Pakai bantuan AI") besides provider, model, and key. Providers: Anthropic, OpenAI, Google, xAI, or another address that speaks OpenAI's language. Changing the provider or address deletes the saved key.
- **A refused key, an unknown model, and an empty quota have messages of their own**, because an admin can do something about them; everything else says "AI tidak menjawab".
- **A suggested score is only saved with "Pakai", Enter, or an own number**; leaving the field does not save it. It is rounded to quarters.
- **There is no limit on how often staff ask AI**; the provider's own spending limit is the place for that.
- **The guide says that the web installer needs R2**, although the app works without it: installing without R2 is only possible by hand for now.

## Progress log

- 2026-12-25: project created; SPEC approved and prototypes reviewed (user).
- 2026-12-25: this plan written.
- 2026-12-25: phase 1. Engine, 47 tests, and `scripts/ujian-load.ts`. 300 registered participants, all started within 15 seconds and saving every 10 seconds (harder than SPEC 14), against `bun run dev`: 2,100 requests besides 900 saves, none failed, every answer came back the same. Rows written per participant: login 1, start 5, submit 2, one per save, 3 with a violation.
- 2026-12-25: phase 2. Wizard, sample, and the participant's pages. TC-35 in Chromium at 360 px: 40 questions, two minutes offline from question 16, a reload, and submitting; all 40 answers were stored.
- 2026-12-25: phase 3. Banks, editor, passages, tags, files, and the audio player. TC-42 in Chromium at 390 px: "Putar" waits for the whole clip, no pause or slider, a headset's pause is undone, the count survives a reload, and it stops at the limit. After the review of phase 2: an answer that is not this app's JSON leaves the exam open, refused saves are tried again after 8 to 60 seconds, and the largest save fits the API.
- 2026-12-25: phase 4. Participants and groups with import, exams with the picker, settings, and archive, sessions with notes, readiness, "Kenapa tidak muncul?", makeup, and close. In Chromium at 1280 and 360 px: an import of pasted cells, the preview of a 450-row `.xlsx`, and an exam from an empty draft to a session. TC-04 is closed except for the card page, which comes with printing (phase 8).
- 2026-12-25: phase 5. Sockets, the monitoring screen, violations, full screen, and every proctor's action. In Chromium with a proctor at 1280 px and a phone at 360 px: a pause shows on the phone after 0.15 seconds; message, lock, unlock, extra time, reload, reset, and going on with the code on a second device all work.
- 2026-12-25: phase 6. The tab Hasil: release, essays, figures, everybody's best, one person's answers, who never came, and an Excel file with three sheets; the participant's result with ranking, key, and explanations; correcting a key. In Chromium: three participants handed in all nine types, two essays were graded with names hidden, the result was announced, and it was read on a phone at 360 px.
- 2026-12-25: phase 7. Import from text, `.docx`, and `.xlsx` with a preview, and a template with an example of every type. In Chromium: a Word file of 40 questions with automatic numbering, a picture, a power, and an equation; one line corrected, all 40 saved with the picture uploaded; then the template itself, one question changed in the editor. The Word file was made by a script after Word's format, not by Word itself.
- 2026-12-25: phase 8. Item analysis in the tab Hasil, and the print pages. TC-36 in Chromium, printed to PDF: 45 cards on 6 pages, an attendance list of 70 on 3, and a recap of two groups, no row cut and the table heading repeated on every page. The import of phase 7 now also saves nothing when a later passage has no title.
- 2026-12-25: phase 9. AI help: settings with an encrypted key, questions from a text into the import box, and suggested essay scores. Tests replace the provider; in Chromium at 1280 and 360 px this app's AI answers were replaced, so no real provider has been asked yet.
- 2026-12-25: phase 10. TC-34: a backup of an app in use loads into an empty database with the same records and no logins, and the pages read the same from it. All staff pages at 1280 and 360 px as admin, and at 360 px as teacher and proctor, without overflow or errors; a proctor gets 404 or 403 for everything but the session. TC-35 again with full screen: 40 answers, two minutes offline, a reload, score 100. The load script at the pace of SPEC 14 and at a harder one: no failed request, no lost answer. The Worker is 326 KiB compressed. `PASANG.md`, `installer.json`, and the note on the Backup page.
