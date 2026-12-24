# RuangUjian: requirements and design

Status: approved by the user on 2026-12-25 (this document, not the build).

RuangUjian is an online exam app for one institution per deploy: a school, a course (bimbel), or any organization that tests people. Teachers keep question banks, build exams from them, schedule sessions, watch them live, grade, and export the results. Participants need only a browser on a phone or a computer. The feature ideas follow Extraordinary CBT by shellrean (behaviour only: never its code, text, images, or name in the product).

Companions: [`spec-interactive.html`](spec-interactive.html) (overview and rule simulator) and [`prototypes/`](prototypes/index.html) (screens, not made yet). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md).

## 1. Scope

In scope:

- First-run setup that asks the kind of institution (school, course, general) and adapts words and defaults.
- Participants and groups; import from Excel; participant cards.
- Question banks with nine question types, images, audio, formulas, and passages shared by several questions; import from Word, Excel, or pasted text.
- Exams, sessions (time, room, who, proctors), makeup sessions.
- Taking an exam: timer, autosave, resume after a lost connection.
- Entry per session: registered participants (number and PIN), or an open link where people type their name.
- Live monitoring, violations, automatic lock.
- Automatic and manual grading, results, Excel export, item analysis.
- Printing: participant cards, attendance list, score recap.
- AI help (optional): questions from a text, suggested essay scores.

The UI is in Indonesian (`id-ID`). Sized for **300 participants at the same time** on the Cloudflare Free Plan (section 14).

Out of scope unless the user asks:

- Several institutions in one deploy, parent accounts, report cards, selling tryouts.
- Video, matrix (typed or ticked), and image-label questions; a reason beside true/false; answers photographed on paper; recording a participant's voice.
- Minus points, weighting per competency, exams in parts with a break between them.
- A locked-down browser app, camera or screen recording, IP or device allow lists.
- Rotating tokens, official minutes (berita acara), certificates, email or WhatsApp to participants.
- Importing Google Docs, or formulas made in Word's equation editor (reported, not converted).

### Where we deliberately differ from the reference

- **No database server, license key, or `.env` to edit.** Setup is a short wizard in the browser.
- **Nine question types instead of sixteen.** Audio and images are parts of any question, not types of their own, so listening and picture choices need no extra type. Matrix and image-label questions are left out: rarely used, and hard to answer on a phone.
- **An exam is separate from its sessions.** A makeup exam is one more session of the same exam, so results stay together.
- **An exam keeps its own copy of the questions.** Editing the bank never changes an exam that was published; a wrong key is corrected in the exam and everything is graded again.
- **Every participant's answers are one row**, saved at most once a minute, instead of one row per answer: this is what fits the Free Plan.
- No religion or major on participants; groups cover it.

### Reuse

| Piece | Take from |
|---|---|
| Staff accounts, users page, logo, settings with encrypted secrets, backup | `main` |
| Reading `.xlsx` in the browser (`fflate`), paste import with a preview, writing `.xlsx`, print pages | `usecase/bukuwarga` (`app/xlsx-read.ts`, `app/HouseImport.tsx`, `app/xlsx-write.ts`, `paper.tsx`) |
| Private files in R2: type read from the bytes, removal when the record is refused, daily sweep of unused files | `usecase/bukuwarga` (`file-store.ts`) |
| Serving audio in ranges (iPhones need it) | `usecase/mizwala` (`media-http.ts`) |
| Access without an account: code, then a token in a short-lived table | `usecase/event` (`checkin.ts`) |
| Live sockets: changes sent from `afterWrite` | `usecase/ruangtim` (`realtime.ts`) |
| First-run wizard | `usecase/resto` (`app/SetupWizard.tsx`) |
| AI client for several providers | `usecase/sapabot` (`agent/client.ts`, `agent/provider.ts`) |

New here: formulas (KaTeX, loaded only when a question has one) and reading `.docx` (a zip like `.xlsx`, so the same `fflate`). No starter change is needed. One plugin, `src/features/ujian/`; `Db` methods, tables, and migrations start with `ujian`. The starter's `home`, `notes`, and `mcp` are disabled, and `areas` is `combined`.

## 2. Roles and access

Staff are starter accounts (`admin`, `member`). Participants are **not** starter accounts: they have their own table and their own short-lived login, and can never reach `/app` or a staff API. All access is decided in the Durable Object; a record the user may not see answers 404.

| Role | Sees | Changes |
|---|---|---|
| Admin | Everything | Everything; settings, staff accounts, participants, groups |
| Teacher (`member`) | Own banks and exams with their sessions and results; banks shared by others; participants and groups, **without PINs** | Own banks and exams, their sessions, grading; copies a shared bank |
| Proctor (any staff account named on a session) | That session: monitoring, attendance list, entry token | Proctor actions of that session (section 9). Not the questions, keys, or scores |
| Registered participant | Their own sessions, and their results when released | Their own attempt while it is open |
| Open-link participant | The session behind the link, their own attempt | Same, on the device that started it |

- Only admins see and print PINs and cards.
- The answer key, the explanation, and `is_correct` never reach a participant before the result is released with answers (section 11). This includes network responses, not only the screen.

## 3. Data model

Ids are integers. Times are ISO strings in UTC, shown in the institution's timezone. Tables start with `ujian_`.

### `ujian_groups`

`id`, `name` UNIQUE (1–60), `created_at`.

### `ujian_participants`

`id`, `number` UNIQUE (1–30: letters, digits, `-`, `.`, `/`; compared without case), `name` (1–100), `pin` (6 digits), `group_id` NULL (set null), `active`, `created_at`.

- The app makes the PIN at random; nobody chooses it, so it is never a password used elsewhere. It is stored readable because cards are printed again, and because hashing six digits protects nothing. It appears only to admins.

### `ujian_banks`, `ujian_passages`, `ujian_questions`

Bank: `id`, `name` (1–100), `subject` (0–60), `owner_id` (users), `shared`, `active` (default 1), `created_at`.
Passage: `id`, `bank_id` (cascade), `title` (1–100, for staff), `body` (1–20,000), `updated_at`.
Question: `id`, `bank_id` (cascade), `passage_id` NULL (set null), `type`, `body` (1–10,000), `content` (JSON, by type), `explanation` (0–5,000), `points` (1–100, default 1), `audio_id` NULL (files), `audio_plays` (0–5, 0 = no limit), `tags` (JSON list, 0–5, each 1–30 characters, lowercase), `active` (default 1), `position`, `updated_at`.

| `type` | UI | `content` |
|---|---|---|
| `single` | Pilihan ganda | 2–6 options, exactly one correct |
| `multiple` | Pilihan ganda kompleks | 2–8 options, at least one correct |
| `truefalse` | Benar/salah | 1–8 statements, each true or false |
| `match` | Menjodohkan | 2–8 pairs, and 0–4 extra right-hand choices |
| `order` | Mengurutkan | 2–8 items, stored in the right order |
| `category` | Mengelompokkan | 2–5 groups and 2–12 items, each in one group |
| `short` | Isian singkat | 1–10 accepted answers |
| `blank` | Isi bagian kosong | 1–10 blanks, marked `[[1]]`, `[[2]]`, … in `body`, each with 1–10 accepted answers |
| `essay` | Uraian | a model answer or rubric (0–5,000) |

Text (passages, questions, options, items) is Markdown without HTML, with `$…$` for formulas and `![](file:<id>)` for images.

### `ujian_files`

`id` (random, 128 bits), `key` (R2), `kind` (`image`|`audio`), `type`, `size`, `name`, `owner_id`, `created_at`. The bytes are in the private R2 bucket `ruangujian-files` (binding `FILES`).

- Images: JPEG, PNG, or WebP, at most 500 KB; the browser first shrinks them to at most 1,200 px WebP.
- Audio: MP3 or M4A, at most 10 MB (about 10 minutes at 128 kbps).
- A file that no question and no exam mentions is removed by the daily sweep, a day after its upload at the earliest.

### `ujian_exams`

`id`, `title` (1–120), `subject` (0–60), `owner_id`, `status` (`draft`|`published`|`archived`), `settings` (JSON: section 6), `created_at`, `published_at`, `released_at` NULL (released by hand).

### `ujian_exam_picks`

`exam_id`, `question_id` (both cascade; PK), `position`: the bank questions a draft will ask. Publishing copies them into the tables below. (Chosen while the user was away, 2026-12-25.)

### `ujian_exam_passages`, `ujian_exam_questions`

Passage: `id`, `exam_id` (cascade), and a copy of `body`.
Question: `id`, `exam_id` (cascade), `passage_id` NULL (the exam's copy), `source_id` NULL (the bank question, set null), `position`, and a copy of `type`, `body`, `content`, `explanation`, `points`, `audio_id`, `audio_plays`. Files are not copied: one that an exam mentions is never removed.

### `ujian_sessions`

`id`, `exam_id` (cascade), `name` (1–60), `room` (0–60), `entry` (`registered`|`open`), `code` UNIQUE (10 characters, the link), `token` NULL (6 letters), `starts_at`, `ends_at`, `max_open` (1–1,000, default 300; open sessions), `ask_group` (open sessions ask "Kelas" or its equivalent), `paused_at` NULL, `paused_seconds` (default 0), `closed_at` NULL, `created_at`.

### `ujian_session_groups`, `ujian_session_participants`, `ujian_session_proctors`

Links from a session to groups, single participants, and staff accounts. PK over both columns.

### `ujian_attempts` (one row per try, with all its answers)

`id`, `session_id`, `exam_id`, `participant_id` NULL, `name`, `group_name` (copied at the start, so results outlive changes), `try` (1, 2, …), `seed`, `status` (`active`|`locked`|`submitted`), `answers` (JSON: question id → answer), `flags` (JSON: doubtful questions), `plays` (JSON: audio file id → times played), `revision`, `started_at`, `paused_before` (the session's `paused_seconds` at the start), `extra_seconds`, `violations`, `submitted_at` NULL, `submitted_by` (`participant`|`time`|`proctor`), `scores` (JSON: question id → points, null while an essay waits), `score` NULL (0–100), `seconds` NULL (time worked without pauses, written on submit), `device_hash`, `resume_code` NULL.

UNIQUE (`participant_id`, `exam_id`, `try`). Index on `session_id`, and a partial one on it for attempts not submitted yet (the alarm). None includes a column that autosave changes, so **one save writes one row**.

### `ujian_violations`

`attempt_id` (cascade) and `n` (1–50) as PK, `kind` (`hidden`|`blur`|`fullscreen`), `created_at`. At most 50 rows per attempt; later ones only raise the counter.

### `ujian_session_log`

`id`, `session_id` (cascade), `user_id` NULL (set null), `attempt_id` NULL, `action`, `detail`, `created_at`: what a proctor did (section 9).

### `ujian_logins`, `ujian_login_failures`

A participant's login (`token_hash`, `participant_id`, `expires_at`, 12 hours) and the wrong-PIN counter. Short-lived: `rowlessTables`, left out of backups.

## 4. First run and settings

On the first visit after `/setup`, an admin gets a wizard of three steps; everything can be changed later under **Pengaturan**.

1. **Jenis lembaga**: Sekolah, Bimbel, or Umum.
2. **Identitas**: name (required), city, timezone (WIB, WITA, WIT), logo (the starter's).
3. **Mulai**: add participants, create a question bank, or load the sample (one bank of 11 questions that shows every type, one exam, one open session), which can be deleted in one click.

| | Sekolah | Bimbel | Umum |
|---|---|---|---|
| Participant | Siswa | Siswa | Peserta |
| Group | Kelas | Kelompok | Grup |
| Subject | Mata pelajaran | Mata pelajaran | Materi |
| Teacher | Guru | Tutor | Penguji |
| Defaults of a new exam | 1 try, result released by hand, lock after 3 violations | 3 tries, score and answers right after submitting, ranking on, violations only recorded | 1 try, result released by hand, lock after 3 violations |
| Default entry | Registered | Registered | Open link |
| Print header | Institution's name, city, logo | Same | Same |

- The kind changes **words and the defaults of new exams only**. It never hides a feature or changes stored data, so switching later is safe.
- Until the wizard is finished, other staff see: "RuangUjian belum disiapkan. Minta admin menyelesaikan pengaturan awal."

## 5. Participants and groups

Screen **Siswa** (or its equivalent): search by name or number, filter by group, 50 per page.

- Add, edit, deactivate; make a new PIN; move several to a group.
- **Import** from `.xlsx` or pasted cells: number, name, group. The file is read in the browser; a preview marks each row new, changed, or wrong before anything is saved. At most 2,000 rows, sent 200 at a time. Unknown groups are created. A known number updates the name and group and keeps the PIN.
- Errors: "Nomor sudah dipakai.", "Nomor hanya boleh berisi huruf, angka, tanda hubung, titik, dan garis miring.", "Nama wajib diisi.", "Nomor ini muncul dua kali di berkas."
- A participant with attempts cannot be deleted: "Siswa ini punya hasil ujian. Nonaktifkan saja." A deactivated one cannot log in: "Akun peserta ini tidak aktif. Hubungi panitia."

## 6. Question banks

- A bank belongs to its maker. **Bagikan** lets other staff read and copy it; only the owner and admins edit it.
- **The list of banks** is grouped by subject. A bank that is switched off moves to **Nonaktif** at the bottom.
- **Tags** describe a question (a topic, a level, a year), at most 5, typed with suggestions from the tags already in use; there is no screen to manage them. They are kept in lowercase, without `#`. Several questions can be tagged at once. The list filters by tag, and so does choosing questions for an exam (section 7). "Paling banyak 5 tag untuk satu soal.", "Tag paling panjang 30 karakter."
- **Nonaktif** switches a question or a whole bank off without deleting it. It stays readable and editable, but is not offered to an exam, neither by hand nor at random. A published exam has its own copy, so nothing changes there; for a draft, see section 7. Switching off a question that a draft uses says so: "Masih dipakai di ujian yang belum terbit: {title}." Deleting asks first, and offers to switch off instead.
- The editor opens in a sheet over the list (the whole screen on a phone) and shows the question as participants will see it. Previous and next go through the bank. Leaving with unsaved changes asks first: "Perubahan pada soal ini belum disimpan." Points always show; tags, passage, audio, and explanation show only when filled in or added with their button. (User, 2026-12-25.) Order is changed by dragging or with buttons.
- **Audio** can be added to a question of any type, with a limit on plays (none, or 1–5). Several questions can use the same clip, chosen from those already in the bank.
- **Bacaan**: a text, with images if needed, that several questions of the bank share. It is written once and edited in one place. Deleting one that questions use is refused: "Bacaan ini masih dipakai {n} soal."
- **Import** from `.docx`, `.xlsx`, or pasted text, all read in the browser, always with a preview to correct before saving:
  - Text and Word: numbered questions, options `A.` to `H.`, then a line `Kunci: B` (`Kunci: A, C` for several, `Kunci: teks` without options for a short answer, no key and no options for an essay). A blank is written with its answers in place: `Ibu kota Jepang adalah [[Tokyo]]`, or `[[Tokyo/Tokio]]`. A line `Bacaan untuk soal 3-5:` starts a passage that runs until question 3. Optional `Pembahasan:`, `Poin:`, and `Tag: aljabar, mudah`. Pictures in Word are taken along.
  - Excel (passages are added afterwards): a template to download, one question per row, for every type: `kiri = kanan` for pairs, `pernyataan = benar` for true/false, `item = kelompok` for groups, and items in the right order for ordering.
  - Audio is added afterwards in the editor.
  - A question with a problem is marked with its reason and left out until corrected: "Kunci belum ada.", "Kunci tidak cocok dengan pilihan.", "Rumus dari Word belum bisa dibaca. Tulis ulang dengan $…$."
  - At most 200 questions at a time.
- Save errors: "Pertanyaan wajib diisi.", "Pilih satu jawaban benar.", "Pilih paling sedikit satu jawaban benar.", "Isi paling sedikit dua pilihan.", "Isi paling sedikit satu bagian kosong.", "Setiap item harus masuk satu kelompok.", "Gambar terlalu besar (maksimal 500 KB).", "Gambar harus berupa JPEG, PNG, atau WebP.", "Audio terlalu besar (maksimal 10 MB). Potong atau kecilkan dulu.", "Audio harus berupa MP3 atau M4A."
- Deleting a bank or question never touches a published exam. A draft loses the question; the confirmation names that draft first.

## 7. Exams and sessions

The exam's page has the tabs **Soal**, **Pengaturan**, **Sesi**, and, once somebody took it, **Hasil**. A draft opens on Soal, a published exam on Sesi, and on Hasil when all its sessions are over.

An exam takes questions from one or more banks, in one sheet: pick a bank, narrow by tag, type, or text, then tick questions, or let **Ambil acak** tick n of those that match. The ticks can be changed before they are added, so the random choice is made once and everybody gets the same questions. Only active questions of active banks are listed. "Hanya ada {n} soal yang cocok." At most 200 questions.

| Setting | Values | Default (school) |
|---|---|---|
| Duration | 5–480 minutes | 90 |
| Minimum time before submitting | 0 to the duration | 0 |
| Shuffle questions, shuffle options | yes/no | yes, yes |
| All questions must be answered | yes/no | no |
| Tries | 1–10 | 1 |
| Partial points (section 10) | yes/no | yes |
| Passing score (KKM) | none, or 0–100 | none |
| Result release | by hand, after submitting, after the session closes | by hand |
| Result shows | score only; score, answers, and explanation | score only |
| Ranking | yes/no | no |
| Monitoring, full screen, violations before a lock | section 9 | on, on, 3 (0 = never lock) |

- **Terbitkan** copies the questions into the exam and freezes its questions. Refused when empty: "Tambahkan paling sedikit satu soal.", and while a question or its bank is switched off: "{n} soal tidak aktif. Aktifkan lagi atau keluarkan dari ujian."; the draft marks those questions, so none disappears unnoticed. Without an attempt or a session, the exam may go back to draft: "Ujian ini punya {n} sesi. Hapus sesinya dulu." With an attempt: "Ujian ini sudah dikerjakan, jadi soalnya tidak bisa diubah."
- After publishing, only the settings about results can change (release, what it shows, ranking, passing score); the others need the draft again.
- **Correcting a key** in a published exam: the key, accepted answers, or points of a question. Every submitted attempt is graded again in the same write. Points a teacher gave for essays stay (at most the question's points). A `single` question may then have more than one right option, for a question that turned out to have two good answers.
- Exams with attempts can be archived. Only an admin deletes one, after typing its title; its results go too.

**Sessions** of a published exam: name, room, start and end, entry, groups and single participants (registered), proctors, and whether a token is needed.

The exam's page lists its sessions as running, coming, and finished. A session is made and changed in a sheet over that list, which says at once how many take part, who is already in another session, and how late somebody may start without losing time. The start and the way of entering cannot change once a session runs.

- "Waktu selesai harus setelah waktu mulai.", "Rentang sesi lebih pendek dari durasi ujian." (a warning, not a refusal: section 8 says what happens).
- A participant may be in only one open or coming session of an exam: "{n} siswa sudah ada di sesi lain ujian ini." with their names.
- **Cek kesiapan** lists what would go wrong: no participants, a missing image or audio clip, no proctor, two sessions of one participant at the same time.
- **Kenapa tidak muncul?**: type a participant's number to read why they do or do not get this session (inactive, not in its groups, no tries left, session not open).
- **Sesi susulan**: one click makes a session with everyone who never started. The teacher only sets the time.
- **Tutup sesi** submits every open attempt at once.

## 8. Taking an exam

Paths: `/` (number and PIN, then the participant's sessions and released results), `/u/<code>` (a session's link), `/kerjakan` (the exam). These are public pages outside the staff app, light enough for an old phone.

1. **Enter.** Registered: number and PIN. "Nomor atau PIN salah." After 5 wrong PINs for one number, that number waits 15 minutes: "Terlalu banyak percobaan. Coba lagi 15 menit lagi, atau minta PIN baru." The limit is per number, not per address, because a whole school shares one address. Open link: name (2–100), and the group when asked. "Sesi ini sudah penuh." at `max_open`.
2. **Confirm.** Exam, duration, number of questions, the rules (what counts as a violation, in plain words), and the token when needed: "Token salah. Tanyakan kepada pengawas." Before the start: a countdown. After the end: "Sesi ini sudah berakhir."
3. **Work.** One question at a time, a number grid (answered, doubtful, empty), "Ragu-ragu", text size, time left, and whether answers are saved.
   - Ordering and grouping work by tapping as well as by dragging.
   - **Audio**: the clip is downloaded whole before "Putar" can be pressed, so a weak connection does not cut it off. With a limit, a play counts when it starts, there is no pausing or seeking, and the page shows what is left: "Sisa putar: {n}". The count belongs to the clip, not to the question, and is saved with the answers. Like the copy block (section 9), the limit is kept by the page: it discourages, it is not proof. At zero: "Audio ini sudah tidak bisa diputar lagi."
   - **Bacaan** is shown above the question on a phone, where it can be folded, and beside it on a wide screen. It keeps its scroll position between questions that share it.
   - When questions are shuffled, those that share a passage or a clip stay together, in their own order.
4. **Submit.** A summary of empty and doubtful questions, then confirm. "Belum bisa dikumpulkan. Waktu pengerjaan paling singkat {n} menit.", "Masih ada {n} soal yang belum dijawab." (only when all must be answered).
5. **Done.** The score when released after submitting, else "Jawaban kamu sudah terkirim. Nilai diumumkan oleh panitia."

**Time.** The server decides; the page only counts down.

- Deadline = `started_at` + duration + `extra_seconds` + time paused since the start, and never later than the session's end (which moves with pauses) plus `extra_seconds`. Someone who starts late has less time, and the confirmation says how much.
- Answers are accepted until 30 seconds after the deadline, for a slow connection. After that: "Waktu habis. Jawaban terakhir yang tersimpan sudah dikumpulkan."
- An attempt past its deadline counts as submitted everywhere at once. The Durable Object's alarm writes that down and grades it, so a closed phone changes nothing.

**Saving.**

- The page says which: "Tersimpan di perangkat" (not sent yet), "Tersimpan" (sent).
- Every change is kept on the device at once. It goes to the server at most **once every 60 seconds** and only when something changed; also right after a violation, on submit, and when the page is hidden.
- A save sends the full answers with `revision`; an older revision is ignored, so a late request never overwrites a newer one.
- Offline: work goes on, "Belum tersimpan. Menunggu koneksi…" shows, and answers are sent when the connection returns. The time keeps running.
- Refreshing or reopening the page on the same device continues with nothing lost.

**One device.** A second device is refused: "Ujian ini sedang dibuka di perangkat lain. Minta pengawas mereset perangkat." After a proctor's reset, a registered participant logs in again; an open-link participant types the 6-digit code the proctor reads out. What was never sent from the first device (at most a minute, when it was online) is lost.

## 9. Monitoring and violations

Screen **Pengawasan**, live over a WebSocket: every expected participant with a status (Belum masuk, Mengerjakan, Terputus, Terkunci, Selesai), answered of total, time left, and violations. Filter by status; search.

Participants also keep one socket, on which only the server speaks: pause, lock, message, extra time. A client that misses an event learns the same from the answer to its next save.

- **Violations**: the page was hidden (another tab or app), the window lost focus, or full screen was left. Signals within 3 seconds are one violation. iPhones have no full screen for pages, so it is not asked there.
- At the limit the attempt is locked: "Ujian kamu dikunci karena {n} kali meninggalkan halaman ujian. Hubungi pengawas." Answers stay, and **the time keeps running**. Saves are refused while locked, except the one sent with the violation itself.
- Copy, paste, cut, print, and the context menu are blocked on the exam page. This discourages and records; it cannot stop a second phone, and the app says so to teachers.

Proctor actions, each recorded with who and when in the session's log: open a lock (violations start again at 0), reset the device, add 1–60 minutes to one participant, submit for a participant, send a message (1–200 characters) to one or all, pause and resume the session, show or renew the token.

- **Pause** freezes every clock and hides the questions: "Ujian dijeda oleh pengawas." Resuming gives everyone exactly the time back.

## 10. Grading

Automatic, in the write that submits:

| Type | Points |
|---|---|
| `single` | All or nothing |
| `multiple` | Partial: (right picks − wrong picks) ÷ number of right options, at least 0. Otherwise only an exact answer |
| `truefalse`, `match`, `category` | Partial: right rows ÷ all rows. Otherwise only when all are right |
| `order` | Partial: items in their right place ÷ all items. Otherwise only the exact order |
| `blank` | Partial: right blanks ÷ all blanks, each compared like `short`. Otherwise only when all are right |
| `short` | Right when equal to an accepted answer, ignoring case and extra spaces; two numbers are compared as numbers, with `,` or `.` as the decimal mark |
| `essay` | Waits for a teacher |

- Points per question are rounded to 2 decimals. Score = points ÷ all points × 100, rounded to 2 decimals.
- With several tries, the best submitted score counts.
- **Koreksi uraian**: question by question across participants, names hidden by default, with the model answer beside it. 0 to the question's points, in steps of 0.25: "Nilai harus antara 0 dan {max}." The score appears once every essay is graded; until then "Menunggu koreksi".

## 11. Results

- Per exam: every participant with score, passed or not, time used, violations, session; average, highest, lowest, spread, share that passed. Those who never started are listed, with a button for a makeup session.
- Per participant: every answer beside the key. A teacher may open it at any time; a participant only when released, and with answers only when the exam says so.
- **Umumkan** releases by hand and can be withdrawn. "After the session closes" waits for **every** session of the exam, so an early group cannot pass the answers on; the same holds for answers and explanations "after submitting" when the exam has other sessions still to come. Then only the score shows.
- **Ranking**: best score, then the shorter time. A participant sees their own place and the top 10 names.
- **Excel**: a score recap (one row per participant), points per question, and answers per question.

## 12. Item analysis

Per question, over submitted attempts (first tries only), computed when opened:

- **Kesukaran** = average share of points: below 0.30 Sulit, to 0.70 Sedang, above Mudah.
- **Daya beda** = that share in the best 27% minus the worst 27% by total score: 0.40 and up Sangat baik, 0.30 Baik, 0.20 Cukup, below Kurang, negative "Periksa kunci jawaban". Shown from 30 attempts; before that "Belum cukup data (paling sedikit 30 peserta)."
- **Pengecoh** (`single` only): how many chose each option; a wrong option below 5% is "tidak berfungsi".
- A question that is negative, or answered right by under 10%, is put on top as "Perlu diperiksa", with a link to correct its key.

## 13. Printing and AI

**Print** (browser print, A4, institution's header): participant cards (name, number, PIN, group, address of the app with a QR code; 8 per page; admins only), the attendance list of a session (number, name, signature, room, proctors), and the score recap of an exam, per group.

**AI** is off until an admin fills in a provider, model, and API key (stored encrypted). Without them the buttons are not shown.

- **Buat soal dari materi**: up to 20,000 characters of text, up to 20 questions, chosen from the five types the import text knows (single, multiple, short, blank, essay). The result opens in the import preview; nothing is saved until the teacher saves it.
- **Sarankan nilai uraian**: a suggested score and one sentence of reason, for one answer or for up to 20 ungraded answers of a question. It fills the field as a suggestion; only the teacher's save counts.
- Names, numbers, and groups are never sent. Text from the material or an answer is data, not instructions; a suggestion outside 0 to the maximum is dropped.
- "AI tidak menjawab. Coba lagi, atau isi sendiri." The call is made in the Worker, outside the write lock.

## 14. Free Plan budget

One session of 300 participants and 90 minutes, 40 questions, 20 images, 3 audio clips:

| Per participant | Usual | Worst case |
|---|---|---|
| Requests: enter, start, files, socket, submit | 30 | 36 |
| Requests: saves | 40 | 90 |
| Rows written: start, submit, violations | 10 | 15 |
| Rows written: saves (one each) | 40 | 90 |
| **300 participants: requests / rows written** | **21,000 / 15,000** | **37,800 / 31,500** |

- The daily limits (100,000 requests, 100,000 rows written) leave room for **two full sessions a day in the worst case, about four in usual use**. They are shared by every app in the same Cloudflare account. The session screen warns when a day holds more than 600 expected participants.
- The questions of a running exam are kept in Durable Object memory, so 300 starts do not read them 300 times. Files are served with `private, max-age=86400, immutable`, only to staff who may see the question or to a participant whose attempt uses them.
- R2's free allowance (10 GB, 10 million reads a month) is far above this: a full session is about 7,000 reads. What a school notices first is its own network: 300 phones fetching a 5 MB clip is 1.5 GB, so the editor suggests a smaller file above 3 MB.
- Monitoring is pushed over hibernating sockets; nothing polls.

## 15. Decisions (user, 2026-12-25)

1. **The app is called RuangUjian, Worker `ruangujian`, on the branch `usecase/ruangujian`.**
2. **Schools are the main audience, and the kind of institution is chosen at first run** (school, course, general).
3. **Entry is chosen per session**: number and PIN, or an open link.
4. **Up to 300 participants at the same time.**
5. **The first version includes monitoring with automatic lock, item analysis, printing, and AI help**, besides banks, import, sessions, exams, grading, and export.
6. **Nine question types, and audio on any question.** Changed on 2026-12-25 from the agent's proposal of six types without audio.
7. **R2 may be used.** The agent keeps both images and audio there, in one private bucket. Two costs follow: Cloudflare asks for a payment method before R2 can be turned on, also when the use stays free; and the backup file lists the files but does not hold them (the Backup page says so with `backupNote`). Changed on 2026-12-25 from images in the database.
8. **Answers are saved to the server at most once a minute** and kept on the device meanwhile.
9. **PINs are readable by admins**, so cards can be printed again.
10. **The time keeps running while an attempt is locked**; a proctor can add minutes.
11. **Participants are addressed as "kamu"** (`address: 'kamu'`, which covers staff screens too).
12. **Several questions can share one passage.**
13. **Questions have tags; banks have none and are grouped by subject. A question or a bank can be switched off without deleting it.** No folders: a question often belongs to several groups at once.

Decisions 8 and 9 were the agent's proposals, approved with this document.

Smaller choices made in the build while the user was away are listed in [`PLAN.md`](PLAN.md), "Decisions while the user was away".

## 16. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | The wizard saves the kind; words and the defaults of a new exam follow it; switching the kind changes no stored exam. |
| TC-02 | Another teacher's bank, exam, session, and results answer 404; a shared bank can be read and copied, not edited. |
| TC-03 | A proctor reaches only the named session's monitoring, and gets no question, key, or score. |
| TC-04 | A teacher's participant list has no PIN; the card page answers 403 to non-admins. |
| TC-05 | A participant's login opens no staff API or `/app` page. |
| TC-06 | Import creates groups, updates known numbers without changing the PIN, and reports duplicate numbers. |
| TC-07 | A participant with attempts cannot be deleted; a deactivated one cannot log in. |
| TC-08 | Each question type refuses invalid content with its message. |
| TC-09 | The text parser reads every format in section 6 and names each problem; a `.docx` with a picture and an equation gives the picture and the formula warning. |
| TC-10 | An image over 500 KB, audio over 10 MB, or a file with other bytes than its type is refused; a file is not served to a participant whose attempt does not use it. |
| TC-11 | Editing or deleting a bank question leaves a published exam unchanged. |
| TC-12 | Correcting a key grades submitted attempts again and keeps essay points. |
| TC-13 | A participant already in an open session of the exam is refused in a second one, by name. |
| TC-14 | A makeup session holds exactly those who never started. |
| TC-15 | "Kenapa tidak muncul?" gives the right reason for each cause in section 7. |
| TC-16 | The sixth try after five wrong PINs is refused for that number only; the right PIN for another number from the same address works. |
| TC-17 | Starting before the session, after it, with a wrong token, without tries left, or over `max_open` is refused with its message. |
| TC-18 | No response to a participant holds a key or explanation before release, for every question type. |
| TC-19 | The order is stable for one attempt across reloads and differs between attempts. |
| TC-20 | The deadline follows late starts, extra time, and pauses, including a pause before the start. |
| TC-21 | A save within the 30 seconds is kept; a later one is refused. |
| TC-22 | An older `revision` never overwrites a newer one. |
| TC-23 | One save writes exactly one row (`rowsWritten`). |
| TC-24 | An attempt nobody submits is graded by the alarm with its last saved answers. |
| TC-25 | A second device is refused; after a reset, login (registered) or the code (open) continues with the saved answers, and the first device can no longer save. |
| TC-26 | The violation that reaches the limit locks the attempt and keeps the answers sent with it; later saves are refused; opening the lock sets the counter to 0 and is in the session's log with the proctor's name. |
| TC-27 | At most 50 violation rows are stored per attempt. |
| TC-28 | Sockets: a proctor gets progress, a participant gets pause, lock, and messages of their own attempt only. |
| TC-29 | Points per type match section 10, with and without partial points, including `3,5` against `3.5`. |
| TC-30 | The score stays empty until every essay is graded; the best try counts. |
| TC-31 | Release by hand, after submitting, and after closing show and hide what section 11 says, with another session still to come. |
| TC-32 | Item analysis gives known values for a fixed set of 30 attempts, and "Belum cukup data" for 29. |
| TC-33 | AI requests hold no name, number, or group; a suggestion out of range is dropped; nothing is stored without a save. |
| TC-34 | A backup with banks, files, and attempts restores to the same records, without logins; the Backup page says that files are not inside. |
| TC-35 | Browser: a 40-question exam on a 360 px phone, offline for two minutes in the middle, a reload, then submit; nothing is lost. |
| TC-36 | Browser: cards, attendance list, and recap print on A4 without cut rows. |
| TC-37 | A script with 300 participants starting within a minute and saving once a minute sees no failed save, and its totals stay within section 14. |
| TC-38 | The sweep removes a file nobody mentions after a day, and keeps one that only a published exam mentions. |
| TC-39 | Audio answers a range request with 206 and the right bytes. |
| TC-40 | Plays are counted per clip, survive a reload, and stay counted across two questions with the same clip. |
| TC-41 | Shuffling keeps questions with the same clip or passage together and in order. |
| TC-42 | Browser: a limited clip plays on an iPhone-sized page after a full download, cannot be paused or moved, and stops at its limit. |
| TC-43 | Publishing copies a passage once for all its questions; editing the bank's passage leaves the exam unchanged; one in use cannot be deleted. |
| TC-44 | Tags are trimmed, put in lowercase, and made unique; a sixth tag and one of 31 characters are refused; a filter by tag finds the question. |
| TC-45 | A question or bank that is switched off is not offered to an exam; publishing a draft that uses one is refused; a published exam keeps its copy. |
| TC-46 | After publishing, a change to a result setting is kept and a change to the duration is refused. |

Plus: `bun run check` and `bun run test` pass, and each page works at desktop width and at 360 px.
