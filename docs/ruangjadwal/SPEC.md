# RuangJadwal: requirements and design

Status: approved by the user on 2026-12-30 (this document, not the build); changed on 2026-12-31 after the prototypes were tried (decisions 12 to 20).

RuangJadwal makes a school's weekly lesson timetable. The person in charge enters teachers, classes, subjects, rooms, and who teaches what; the app places every lesson without clashes, and the rest is finished by hand on a board. One deploy serves one school. The way of working follows aSc Timetables (behaviour only: never its code, text, or images). The rules come from the timetable workspace of Absensi Santri; its code is not ported, because its solver never moves a lesson once placed and ignores rooms and subject rules.

Companion: [`prototypes/`](prototypes/index.html) (screens). This file wins on any disagreement. Build order: [`PLAN.md`](PLAN.md).

## 1. Scope

In scope, first version:

- One guided page from an empty school to a timetable, with a calculation of the teachers needed, and sample data that can be removed.
- Bell patterns: lesson times that differ per level and per day, with breaks and activities.
- Teachers, subjects, classes, rooms; import by pasting cells or from `.xlsx`.
- Unavailable times of teachers, classes, subjects, and rooms.
- Lessons: a subject for one or more classes, by any number of teachers up to 10, split into blocks (2+2+1 periods), at a fixed time where needed.
- A check of the data before generating, automatic placement, and reasons for what could not be placed.
- A board to move, swap, lock, and undo.
- Drafts, one published timetable, a public link, printing, and Excel export.

Since the second version: rules of the school (section 13).

Sized for **40 classes, 80 teachers, and 10 periods a day** on the Cloudflare Free Plan. Hard limits: 100 classes, 200 teachers, 100 subjects, 100 rooms, 1,500 lessons per term, 30 drafts per term. The Free Plan allows 5 million rows read and 100,000 written a day in the whole account; over it, the app stops until 00:00 UTC, so what a page costs is tested (TC-37).

The UI is in Indonesian (`id-ID`).

Out of scope unless the user asks:

- Several schools in one deploy, subscriptions, payments.
- Splitting a class into groups that have different lessons at the same time (boys/girls). Electives across whole classes work as one combined lesson (section 7); which student takes which elective stays outside the app.
- Alternating weeks (A/B) and lessons that run only part of a term.
- Two people editing the same draft at the same time (the second save is refused, section 10).
- Teacher accounts, teachers entering their own unavailable times, substitution for a day or a few weeks, attendance, exam timetables.
- Notifications by email or WhatsApp.
- An API or any connection to Absensi Santri or another app; data leaves through Excel (section 12).

### Where we deliberately differ from the reference

- **Nothing to install, no file to pass around.** The data is in the school's own deploy.
- **A lesson can be placed only where it fits.** The board refuses a clash and says which one, instead of accepting it with a warning.
- **Unavailable times are clock times, not period numbers**, so they stay right when levels have different bells.

### Reuse

| Piece | Take from |
|---|---|
| Accounts, users page, logo, settings, backup, data tables, paste import with a preview | `main` |
| Reading and writing `.xlsx` in the browser (`fflate`), print pages | `usecase/ruangujian` (`xlsx-read.ts`, `xlsx-write.ts`, `app/print/`) |
| Heavy work in a Web Worker | `usecase/silsilah` (`app/tree/useTreePreparation.ts`) |
| First-run wizard | `usecase/resto` (`app/SetupWizard.tsx`) |

New here: the solver and the board, its dragging too: a board has a thousand cards, and a library that listens on each one is slower than one listener for all. No starter change is needed. One plugin, `src/features/jadwal/`; `Db` methods, tables, and migrations start with `jadwal`. The starter's `home`, `notes`, and `mcp` are disabled, and `areas` is `combined`.

## 2. Roles and access

Access is decided in the Durable Object. A record the user may not see answers 404. Public signup stays off (the starter's default).

| Role | Sees | Changes |
|---|---|---|
| Admin | Everything | Everything |
| Member (only when an admin adds one) | The published timetable | Nothing |
| Anyone with the public link | The published timetable, while the link is on | Nothing |

The public link shows names of teachers, classes, subjects, and rooms, and nothing else: no unavailable times, notes, drafts, or codes.

## 3. Data model

Ids are integers. `created_at` and `updated_at` are ISO strings in UTC. Times of day are minutes after midnight. Days are 1 (Senin) to 7 (Ahad). Names are compared without case. Tables start with `jadwal_`.

### `jadwal_terms`

`id`, `name` UNIQUE (1–60, "2026/2027 Ganjil"), `active` (exactly one is), `created_at`.

`lessons` has the term's lessons as one JSON value, written in the same transaction as every change of them, so that a page or a save of the board reads them in one row instead of 6,000. The tables below stay the truth; null means read them.

### `jadwal_bells` (UI: Pola jam)

`id`, `name` UNIQUE (1–60), `days` (JSON: day → list of `{ start, end, kind, label }`), `updated_at`.

- `kind` is `lesson` or `other` (Istirahat, Upacara, Salat). Lesson periods are numbered per day in time order. A day without periods is off.
- At most 24 entries a day (a boarding school goes from dawn to night), in time order, without overlap: "Jam ke-{n} hari {hari} bertabrakan dengan jam sebelumnya."

### `jadwal_teachers`, `jadwal_subjects`, `jadwal_rooms`, `jadwal_classes`

All four: `id`, `name` UNIQUE (1–100), `code` UNIQUE (1–12, printed in small cells), `active`, `created_at`. Besides:

- Teacher: `max_per_day` NULL (1–16 periods); `load` NULL (1–60 periods a week, else the school's full load); the subjects taught, in `jadwal_teacher_subjects`.
- Subject: `color` (one of 12); `teaching`: `teacher` (default), `class_teacher` (Diajar guru kelas), or `none` (an activity without a teacher); `rooms` (JSON list of 0–10 rooms, the start value for its lessons).
- Room: `capacity` (1–20 lessons at the same time, default 1; a sports field may hold more); `site_id` NULL.
- Class: `level` (0–30, for grouping), `bell_id`, `room_id` NULL (its home room), `teacher_id` NULL (Guru kelas), `site_id` NULL.

### `jadwal_sites` (UI: Lokasi)

`id`, `name` UNIQUE (1–60). Optional, for schools with buildings or campuses far apart: there are none, or two or more. Then every class and room has one, at first the first site. A site with classes or rooms cannot be deleted: "{lokasi} masih dipakai 3 kelas dan 1 ruang." Deleting the last but one turns sites off again.

### `jadwal_times` (UI: Waktu kosong)

`term_id`, `owner_kind` (`teacher`|`class`|`subject`|`room`), `owner_id` (PK over the three), `marks` (JSON list of `{ day, start, end, mark }`), with `mark` `no` (Tidak bisa) or `avoid` (Sebaiknya jangan). A time without a mark is free. The server removes the row together with its owner.

### `jadwal_lessons` (UI: Pelajaran), `jadwal_lesson_teachers`, `jadwal_lesson_classes`, `jadwal_lesson_rooms`

Lesson: `id`, `term_id` (cascade), `subject_id`, `blocks` (JSON list of lengths, `[2,2,1]`: 1–10 blocks of 1–6 periods), `across_break` (default 0), `all_rooms` (default 0), `fixed` (JSON list, per block `{ day, period }` or null), `note` (0–200), `updated_at`.
The links have a PK over both columns: 0–10 teachers, 1–20 classes, 0–10 rooms.

- All classes of a lesson use the same bell pattern: "Kelas gabungan harus memakai pola jam yang sama."
- Rooms are the ones the lesson **may** use, and each block gets one of them; with `all_rooms` it takes all of them at once. Without any, the lesson uses the home room when it has one class, else no room.

### `jadwal_rules` (UI: Aturan sekolah)

`id`, `term_id` (cascade), `rule` (JSON: `kind`, `strict`, `subjects`, `classes`, `teachers`, `edge`, `n`; section 13). An empty list of classes or teachers means all.

### `jadwal_drafts`

`id`, `term_id` (cascade), `name` (1–60), `status` (`draft`|`published`|`archived`), `placements` (JSON list), `snapshot` (JSON, NULL while a draft), `revision`, `created_at`, `updated_at`, `published_at` NULL.

- A placement is `{ lesson, block, length, day, period, room, locked }`; `period` is the number of its first lesson period in the classes' pattern. **All placements of a draft are one row**, so a save writes one row, not one per lesson.
- A draft is live: it follows later changes of lessons and bells. A placement whose lesson or period no longer exists, or whose length changed, counts as not placed.
- `snapshot` is a copy of everything needed to show the timetable (names, codes, colours, bells, lessons), made on publishing. A later change of the data never changes a published or archived timetable.

### `jadwal_link`

One row: `code` (16 random characters), `enabled`. It is made, switched on, when a timetable is published for the first time.

## 4. First run and settings

After `/setup`, an admin gives the school's name, city, first day of the week (Senin default; Sabtu or Ahad for schools that are off on Jumat), and the name of the semester. Then the guided page of section 5 opens: empty, or with one of six sample schools, each with a complete division of tasks and invented names: SD (class teachers, two bell patterns, a ceremony), SMP in mornings and afternoons (a rule for teachers in both), SMA with electives, SMK with two majors (practice of six periods), SMP and SMA of one foundation, and a pesantren (Friday off, a daily halaqah, two sites). **Ganti contoh** loads another one, after saying that everything goes, also the drafts and the published timetable; a school without any data can load one too. Over data of the school itself it is refused. **Hapus data contoh** empties the school again, after a question that says it also takes what was added since; the school's name and the terms stay.

Settings (starter engine): `jadwal.school`, `jadwal.city`, `jadwal.firstDay`, `jadwal.load` (full load of a teacher, 24 periods a week), `jadwal.travel` (0–240 minutes to change site, default 15), `jadwal.sample` (hidden: the sample is loaded), and the three priorities of section 9.

**Semester.** A new term may copy the lessons and unavailable times of another. Teachers, classes, subjects, rooms, and bell patterns are shared by all terms. Deleting a term deletes its lessons and drafts, after typing its name; the active one is refused: "Semester aktif tidak bisa dihapus."

## 5. The guided page

Screen **Susun jadwal**: everything needed for a timetable on one page, in six steps, without leaving it. A bar at the top shows for each step what is there, what is missing (a number), or what is wrong (red). Any step can be opened at any time, and everything saves itself. An empty school first sees what to prepare: lesson times, classes, subjects with hours, teachers.

1. **Jam belajar.** Per pattern: first lesson, minutes per period, periods per day (0 is off), breaks. The clock times are worked out and shown for every day that differs. **Atur per hari** gives a day its own first lesson and breaks (Friday). Times are shown and typed as 24 hours.
2. **Kelas.** A level and its number of classes make the classes, named with letters (VII-A), numbers (X-1), or only the level (when it has one class). Names can be changed. A class can have a class teacher. One line offers **Lebih dari satu lokasi**; until it is chosen, nothing in the app mentions sites. After that: the names of the sites, the minutes to change site (one number for all of them), and a site beside each class and, in step 3, each room.
3. **Mapel.** A table of hours a week, subjects by levels, with the sum per level against its week.
   - **Atur per kelas** opens a level into its classes, for majors with other subjects.
   - The split into blocks is chosen from a list that says it in words ("2+2+1: tiga pertemuan"), or typed. A total no split can hold is refused with a message, never changed silently; the limits are those of section 3.
   - Per subject: name, code, who teaches (guru mapel, guru kelas, tanpa guru), rooms, and **Waktu tetap** (below).
   - **Ruang sekolah**: the special rooms, with a name and how many lessons fit at once.
   - "Isi dengan mapel umum" first lets the user untick subjects.
4. **Guru.** Names, one per line or pasted from Excel; a second column, or text after a tab or " - ", gives the subjects, separated with commas. A preview shows what is new and which subjects are unknown before saving. Next to it: hours, teachers needed, and teachers there per subject. A teacher has a name, code, subjects, own load, unavailable times (section 6), and **Ganti guru**.
5. **Pembagian tugas.** Classes by subjects, with the teacher in each cell; the hours of each teacher against load and free time.
   - **Bagikan otomatis** gives lessons without a teacher to those who teach the subject: a class teacher their class, nobody more than their load or free time, and no time at which they are unavailable. It moves lessons between teachers when that makes room, and says how many are left and why.
   - **Pelajaran khusus**: combined classes, several teachers, own rooms (section 7).
6. **Buat jadwal.** Section 9.

**Hitung kebutuhan guru** stands beside every step: classes × hours ÷ load, but not less than the lessons that run at the same time; against the teachers there. Typed numbers answer "what if" and change nothing. It never advises a load above the periods in a week.

**Waktu tetap** gives the blocks of a subject a day and period for chosen classes: separately, or for all together as one lesson (a ceremony on Monday, first period).

**Ganti guru** puts another teacher, existing or new, in all lessons of this one, or only in chosen classes. Places in drafts stay; clashes that follow are listed on the board. The first teacher stays in the list, without lessons.

Rules for all lists:

- A missing code is made from the name, and can be changed.
- **Import** by pasting cells or from `.xlsx`, both through the same preview: rows new, changed, or wrong before anything is saved. A known code updates its row. Every row is saved or none; wrong rows can be left out only by saying so. An empty cell leaves what is there.
- "Nama wajib diisi.", "Nama sudah dipakai: {name}.", "Kode sudah dipakai: {code}.", "Pola jam \"{name}\" tidak ada."
- A teacher or room that a lesson of this term uses cannot be deleted: "{name} masih dipakai di {n} pelajaran." A record that only another term uses goes out of use (`active` 0): it stays in that term and leaves the lists of the others, and adding its name brings it back. A subject or class is deleted with its lessons, after a question that has the count; it is refused when the published timetable of the term has them: "{name} masih ada di jadwal yang terbit. Kosongkan jamnya dan terbitkan jadwal baru dulu, baru {name} bisa dihapus."
- A pattern that a class uses cannot be deleted: "Pola jam ini masih dipakai {n} kelas."

## 6. Unavailable times

A grid of days × periods, opened from a teacher, class, subject, or room. A click goes Bisa → Sebaiknya jangan → Tidak bisa; a click on a day or period header sets the whole row or column.

- For whole days and half days there are buttons: a day, and per pattern "Hanya {pattern}" (only mornings, only afternoons).
- The grid shows the class's own bell pattern. For the others the user picks a pattern to look through. Marks are saved as clock times and apply to every pattern.
- A period counts as marked when it **overlaps** the mark, even by a minute.

## 7. Lessons

Most lessons come from the tables of steps 3 and 5. **Pelajaran khusus** opens one lesson in a sheet, for what a table cannot show; the list can be viewed per class or per teacher.

- A lesson: subject, classes, teachers, blocks, rooms, whether a block may continue over a break. Blocks are picked from suggestions for a weekly total (5 → 2+2+1, 3+2, 1×5) or typed as `2+2+1`.
- **Tambah untuk beberapa kelas** makes the same lesson separately for each chosen class. **Gabungkan** makes one lesson for all of them together. The form says which in words: "4 pelajaran, satu per kelas" or "1 pelajaran untuk 4 kelas sekaligus".
- **Memakai semua ruang** (`all_rooms`) is for lessons that split up: **electives** are one combined lesson of the classes (subject "Pilihan A"), with a teacher and a room for each choice, all at the same time. The note says who teaches what.
- **Import**: class, subject, teacher, blocks, room. Several classes, teachers, or rooms in a cell are separated with `+` and mean together; rooms separated with a comma are a choice. A row for a class and subject that already have a lesson changes that lesson. Names or codes both match. An unknown one is an error, never created.
- "Pilih paling sedikit satu kelas.", "Blok harus ditulis seperti 2+2+1.", "Guru \"{name}\" tidak ada."
- A lesson may be saved without a teacher. When its subject needs one, it counts as missing: in step 5, in Cek data, in the result, on the board, and when publishing.
- The same subject and class twice is allowed (two teachers who share the hours), with a note: "Kelas ini sudah punya pelajaran {mapel}."

## 8. Rules and the data check

One pure module, `rules.ts`, without storage or browser code, is used by the solver, the board, and the server, so they can never disagree.

**Hard rules.** A placement is a conflict when:

| Id | Rule | Message |
|---|---|---|
| H1 | A class has two lessons at once | "{kelas} sudah ada {mapel}." |
| H2 | A teacher has two lessons whose **clock times** overlap, also between bell patterns | "{guru} sudah mengajar {kelas} pukul {jam}." |
| H3 | A room has more lessons at once than its capacity (with `all_rooms`: any of them) | "Ruang {ruang} sudah dipakai {kelas}." |
| H4 | A teacher, class, subject, or room is marked Tidak bisa | "{name} tidak bisa pada jam ini." |
| H5 | A block does not fit in the day, or runs over a break without permission | "Tidak cukup {n} jam berurutan." |
| H6 | A teacher passes their maximum periods a day | "{guru} sudah {n} jam pada hari ini." |
| H7 | A lesson has two blocks on one day, unless it has more blocks than the class has days | "{mapel} sudah ada pada hari ini." |
| H8 | A block with a fixed time is somewhere else | "{mapel} sudah ditetapkan {hari} jam {n}." |
| H9 | A teacher has two lessons on one day at different sites, with fewer minutes between them than it takes to change site | "{guru} mengajar di {lokasi} sampai pukul {jam}, perlu {n} menit untuk pindah." |
| H10 | Subjects that the school keeps apart are on one day of a class | "{mapel} tidak boleh sehari dengan {mapel} di {kelas}." |
| H11 | Subjects that may not follow each other do, without a break in between | "{mapel} tidak boleh berurutan dengan {mapel} di {kelas}." |
| H12 | A subject is outside the first or last periods it is kept to | "{mapel} tidak boleh di jam ini menurut aturan." |
| H13 | A lesson is not at the same time as the one of another class | "Harus bersamaan dengan {kelas}, yang ada di {hari} jam {n}." |
| H14 | A teacher is in two bell patterns on too many days | "{guru} sudah {n} hari mengajar di lebih dari satu pola jam." |

H10 to H14 come from the rules of the school that are "Harus" (section 13).

Lessons that end when another starts do not overlap.

A lesson is held at the site of its rooms, or without rooms at the site of its (first) class. H9 looks at clock times, so a break counts as time to move. It is for teachers only: a class that goes to a room at another site gets no extra time.

**Cek data** runs before generating and lists what can never work, each with a link to where it is fixed. An error does not stop generating; the button then says "Tetap buat jadwal".

- A class has more periods than its week, without the times it is away: "{kelas}: {n} jam pelajaran, hanya ada {m} jam."
- A teacher has more periods than their free time: "{guru}: {n} jam mengajar, hanya ada {m} jam kosong.", or than their maximum a day allows: "hanya bisa {m} jam dengan paling banyak {k} jam sehari." With lessons in several patterns, as many periods count as fit one after another.
- A block fits nowhere, even in an empty timetable; the text is that of "Not placed" in section 9.
- A lesson has more blocks than days on which it can be: "{pelajaran}: {n} pertemuan seminggu, tetapi hanya ada {m} hari yang bisa."
- The lessons that can only be in one room are more than it can hold: "Ruang {ruang}: {n} jam pelajaran, hanya cukup untuk {m} jam."
- A rule of the school that cannot be kept, with **Lihat aturan**: subjects apart that need more days than a class has; more periods than the first or last ones of the week, for a class or for a teacher; classes at the same time with one teacher, with another split of the hours, or without a time that suits both.
- Fixed times that clash or do not exist, and lessons that stay in the draft to start from and clash there.
- Warnings: lessons without a teacher whose subject needs one: "{n} pelajaran belum punya guru. Tempatnya tetap dicarikan, tanpa melihat jadwal guru."; a class without lessons; a teacher whose hours fill 90% or more of their free time.

## 9. Generating

Step **Buat jadwal** of the guided page: choose what to place (all classes, or some) and **Mulai dari**: an empty timetable, or a draft of which locked lessons and the other classes stay. Then start. It runs **in the browser, in a Web Worker**: the Free Plan gives a request too little CPU time, and here a long search costs nothing.

- Lessons with a fixed time are placed first and never move. Locked lessons, and lessons of classes that were not chosen, stay where they are.
- It first places every block, hardest first, then improves: it takes out a block that is in the way and places it again elsewhere, and keeps the best result so far.
- The page shows real numbers (blocks placed of total, score, time) and **Berhenti**, which keeps the best result. The other steps can be opened meanwhile. It ends by itself when everything is placed and the score stopped improving, or at the chosen limit: Cepat 15 seconds, Normal 60, Teliti 300.
- The result says two things apart: how many lessons have a place, and what is still missing ("3 pelajaran belum punya guru", with a link). Only when nothing is missing does it say "Jadwal lengkap". The board uses the same words.
- The result is a **new draft** ("Draf 4"); generating never changes an existing one. When it cannot be saved it stays on the page with **Simpan lagi**. The list of drafts stands below, with what each one misses and its empty periods.
- The same data and seed give the same result for the same number of steps. "Coba lagi" uses another seed.
- Leaving the page while it runs asks first: "Pembuatan jadwal masih berjalan."
- The result lists the rules marked Sebisanya that are not kept, with how often; the board shows their number.
- When something cannot be placed, the rest still is: a block that fits nowhere never costs others their place for long.

**Soft rules**, in order of weight. An unplaced block always weighs more than all of them together.

| Rule | Priority (Abaikan, Penting, Sangat penting) |
|---|---|
| A class has no empty period between two lessons; free periods are at the end of the day | Sangat penting |
| Few empty periods for a teacher between lessons | Penting |
| Few days on which a teacher changes site | as empty periods for a teacher |
| Blocks of a lesson spread over the week, not on days next to each other | Penting |
| The periods of a class are shared evenly over its days | Penting |
| Times marked Sebaiknya jangan are avoided | always |
| Rules of the school marked Sebisanya | always, as Sangat penting |

**Not placed.** Each remaining block says why, from counting every possible place: "Matematika 7A (2 jam): dari 40 tempat, 22 karena Pak Ahmad sudah mengajar, 18 karena 7A sudah terisi." When one lesson is all that blocks a place, it is named: "Bisa di Senin jam 3 kalau Fisika 8B dipindah."

## 10. The board

Screen **Papan**, for one draft: days and periods across, classes down. Other views: one class, one teacher, one room, each with its times marked "Tidak bisa"; lessons at the same time stand side by side. The lessons not placed yet are in a tray above the board. A phone opens the view of one class.

- Cells show names as far as they fit, and codes in cells of one period; a teacher is the first name with its title, and more of the name when another teacher has the same (Ahmad F., Ahmad R.); the bar above the board gives everything in full for the lesson pointed at. The names of days stay visible while scrolling, and every lesson in the view of one class, teacher, or room shows its start time.
- **Rekap guru**: all teachers in one table, with the periods of each day, the week against the load, idle periods, and days with lessons in more than one pattern or at more than one site. A row opens the teacher's timetable.
- Picking up a lesson colours every place: free, possible by swapping with one lesson, or refused with its reason. A lesson dropped on a refused place goes back. When lessons in the way are all that refuses it, **Keluarkan {lessons}, taruh di sini** puts them in the tray.
- **Tukar**: dropped on another lesson, both change places when both then fit; the other one goes to the time that came free, as near its start as it fits. A move keeps the room when it can.
- Everything also works without dragging: choose a lesson, then a place. This is the way on phones and with a keyboard: the arrow keys go from card to card, and from place to place once a lesson is chosen; Escape cancels. A mouse drags; a finger scrolls and taps.
- **Kunci** a lesson, or all of a class, teacher, or day. A locked lesson cannot be moved: "Pelajaran ini dikunci."
- Lessons that must be at the same time (H13) move together: "Pindah bersama {kelas}." This needs a time that is free for all of them; they do not swap with others.
- Undo and redo, 50 steps, until the page closes.
- **Conflicts** can still appear in a draft, when the data changes afterwards. They are listed at the top and marked red; the board never makes a new one.
- **Saving** is automatic, 2 seconds after the last change, and the page says "Tersimpan" or "Belum tersimpan". A save sends the `revision` it started from. Another one is refused: "Draf ini sudah diubah di tempat lain. Muat ulang untuk melanjutkan." A save that failed for another reason is tried again after 15 seconds or with **Simpan lagi**. Leaving the board saves at once.
- When the data changed elsewhere so that a placement points to nothing, the save is refused too; the board then reads the data again, leaves out what is gone, saves, and says so.
- The server checks that each placement points to an existing lesson, block, period, and allowed room, works out the conflicts itself, and returns them.

## 11. Drafts and publishing

Screen **Jadwal**: the published timetable and the drafts of the term, each with blocks not placed, lessons without a teacher, conflicts, and empty periods of classes and teachers side by side, so the better one can be chosen. Rename, copy, delete, and the link. The archive only names its timetables; each opens on the board, to look at.

- **Bandingkan** puts two of them side by side: their numbers, and the lessons that differ in time, room, or teacher, for all classes or one. Blocks of a lesson with the same length are alike.

- **Terbitkan** archives the timetable that was published in the term, in the same write. Refused with conflicts: "Masih ada {n} bentrok. Selesaikan dulu di papan." With blocks not placed it asks: "{n} pertemuan belum mendapat tempat. Tetap terbitkan?" and the same for lessons without a teacher (a block is a "pertemuan" in the UI, a lesson a "pelajaran"). The question has the numbers of that moment; when the data changed since, publishing is refused and asked again. The question also asks for the **name**, filled in already: a draft that only has a number gets that of the term ("Jadwal 2026/2027 Ganjil", then "… (2)"), another keeps its own. Only admins see the name; guests see the school, the term, and the date. Afterwards the page says who can see it now, with the public link, Cetak, and Excel.
- A published timetable cannot be changed: it is copied to a new draft and published again. The board shows it without the tools, with the data of the day it was published.
- **Jadikan draf** also works for an archived one. Lessons that no longer exist are left out, and the app says how many.
- The published timetable cannot be deleted: "Jadwal yang terbit tidak bisa dihapus."
- "Paling banyak 30 draf per semester. Hapus yang tidak dipakai."

## 12. Showing, printing, exporting

- **Public link** `/j/<code>`: the published timetable of the active term; choose a class, teacher, or room, by name or by searching; opens on today by the clock of the phone, marks the lesson that is on now, and remembers the choice on that phone. A wide screen shows the whole week. A member sees the same page after signing in, at **Jadwal**, also when the link is off. Not indexed by search engines. An admin turns it off or renews it, and the old address then answers 404. Without a published timetable: "Jadwal belum diterbitkan."
- **Print** (A4, from the browser, also to PDF): one page per class, per teacher, or per room, for one or all of them; the week stands by the clock and shares the height of the page, so it always fits, and blocks without a place are named below it. And one large table of all classes, lying down, over as many pages as stay readable, with a page that explains the codes. In colour or without. School name, logo, term, and publishing date at the top. A draft prints "DRAF".
- **Excel**: one list with a row per lesson period and class (day, period, start, end, class, subject, teacher, room), then a sheet per class and a sheet per teacher. Made in the browser, from any timetable.

The public page is served from memory in the Durable Object and changes only on publishing, with another active term, or with the link, so visits read no rows (three when the object has slept). The timetable is inside the page, so a visit is one request.

## 13. Rules of the school

Below the priorities of step 6, **Aturan sekolah** lists the school's own rules; most schools need none. A rule belongs to a term and is copied with it, 30 per term at most. Each is **Harus** (a hard rule of section 8) or **Sebisanya** (a soft rule of section 9), and says in one sentence what it does.

| Kind | UI | For | Id |
|---|---|---|---|
| `apart` | Tidak di hari yang sama | two or more subjects, all or chosen classes | H10 |
| `next` | Tidak berurutan | as above; a break in between is enough | H11 |
| `only` | Hanya di jam pertama atau terakhir | one or more subjects, `n` periods, all or chosen classes | H12 |
| `together` | Serentak di beberapa kelas | one or more subjects, all or at least two chosen classes | H13 |
| `patterns` | Guru di dua pola jam | at most `n` days a week (0 to 6), all or chosen teachers; shown when there are two patterns | H14 |

- `apart` and `next` are about different subjects of one class; two blocks of one subject are H7.
- `together` pairs the blocks of the lessons by their order, and only blocks of the same length. The solver and the board move them together.
- A deleted subject, class, or teacher leaves the rules; a rule that is then about too few of them goes.
- A published timetable keeps no rules: they say how it was made, not what it is.
- They are part of `rules.ts`, so the solver, board, and server all follow them. **A rule that the solver does not follow is never shown in the UI.**

## 14. Decisions (user, 2026-12-30)

1. **One deploy per school, not a SaaS.** No tenant column anywhere.
2. **A new app on the websiap starter, for Cloudflare Workers**, not a port of the workspace in Absensi Santri.
3. **The name is RuangJadwal**, on the branch `usecase/ruangjadwal`.
4. **No API to Absensi Santri.** RuangJadwal stands on its own.
5. **No groups within a class.** Boys and girls are in separate classes already, so a class always has its lessons together.

Proposed by the agent, confirmed with the approval of this document:

6. **Size**: 40 classes, 80 teachers, 10 periods a day.
7. **Bells may differ per level and per day.**
8. **First version has combined classes, several teachers per lesson, and rooms.**
9. **Only admins sign in.** Teachers read the timetable through the link or on paper.
10. **The solver runs in the browser.** The page must stay open while it works.
11. **Drafts follow the data; published timetables are frozen copies.**

Asked for or approved by the user on 2026-12-31, after the review in [`REVIEW.md`](REVIEW.md):

12. **One guided page** of six steps instead of separate screens for data, lessons, and generating, with a calculation of the teachers needed.
13. **Lessons with 0 to 10 teachers**: activities have none, a halaqah has many. A teacher has subjects and a load.
14. **Up to 24 entries a day** in a bell pattern.
15. **"Mulai dari"** when generating, and **"Keluarkan …, taruh di sini"** on the board.
16. **Fixed times**, also for all classes together.
17. **Ganti guru** without losing the timetable.
18. **Class teachers** for schools that work with them, and **hours per class** where a level has majors.
19. **Pasting "name, subjects"** for teachers, class names with numbers, and one table of all teachers.
20. **Electives are one combined lesson that takes all its rooms.** Decision 5 stands: no groups within a class.
21. **Time to change site is an option**: some schools have teachers at two buildings or campuses.

## 15. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check. "Solver" checks test the pure module, count steps instead of seconds, and use fixed seeds.

| Id | Check |
|---|---|
| TC-01 | An anonymous visitor and a member cannot read or change master data, lessons, or drafts; a member reads the published timetable |
| TC-02 | Overlapping periods in a bell pattern are refused with the day and period |
| TC-03 | An import with one wrong row saves nothing; a known code updates its row |
| TC-04 | A record in use cannot be deleted, and the message has the count; one that only another term uses stays there |
| TC-05 | Classes with different bell patterns cannot share a lesson |
| TC-06 | H1–H9: for each, one placement just inside the rule and one just outside |
| TC-07 | H2 across patterns: 07.00–07.45 and 07.40–08.20 clash for one teacher; 07.00–07.45 and 07.45–08.25 do not |
| TC-08 | A mark made through one pattern applies to a class with another |
| TC-09 | A room with capacity 2 takes two lessons at once and refuses a third |
| TC-10 | Cek data reports each case of section 8, and nothing for the sample schools |
| TC-11 | Solver: no result ever breaks a hard rule, over 50 generated schools |
| TC-12 | Solver: places every block of generated schools known to have a solution, 40 classes with 75% and with 90% of periods filled, in 10 of 10 seeds each |
| TC-13 | Solver: locked lessons and classes not chosen do not move |
| TC-14 | Solver: the same seed and steps give the same result |
| TC-15 | Solver: the reasons for a block not placed add up to the number of possible places |
| TC-16 | Generating makes a new draft and leaves the others unchanged |
| TC-17 | A save with an old revision is refused and changes nothing |
| TC-18 | A save with an unknown lesson, period, or a room that is not allowed is refused |
| TC-19 | A lesson whose blocks changed is not placed in the draft, and unchanged in the published timetable |
| TC-20 | Publishing is refused with a conflict; without one it archives the previous timetable of the term in the same write |
| TC-21 | The public link shows only the fields of section 2; off or renewed, the old address answers 404 |
| TC-22 | A visit to the public page after the first reads no rows |
| TC-23 | Browser: a full generate of 40 classes keeps the page responsive, and Berhenti keeps the best result |
| TC-24 | Browser: move, swap, lock, and undo work by dragging, by keyboard, and by tapping at 360 px |
| TC-25 | Browser: every class prints on one A4 page |
| TC-26 | The Excel list has one row per placed lesson period and class |
| TC-27 | Solver: fixed blocks are at their time in every result; two that clash are an error of Cek data |
| TC-28 | A lesson with `all_rooms` is refused when one of its rooms is taken, and holds all of them |
| TC-29 | Ganti guru changes every lesson of the teacher and no placement, and new clashes are listed |
| TC-30 | Hours: 18 as 6+6+6 is accepted; a total or split outside the limits is refused and nothing changes |
| TC-31 | Bagikan otomatis: never above load or free time, class teachers get their class, and it finds a full division where moving one lesson makes room |
| TC-32 | Pasted teachers: "Agus - Matematika, IPA" gives a name and two subjects; an unknown subject is shown before saving |
| TC-33 | A result, a draft, and publishing name the lessons without a teacher; an activity is not counted |
| TC-34 | Browser: an empty school gets a timetable on the guided page alone, at desktop width and at 360 px |
| TC-35 | H9: exactly the time to change site is enough, one minute less is not, before and after the other lesson; a break counts; without sites nothing changes; a solver result never breaks it |
| TC-36 | A full backup loaded into an empty database shows the same terms, drafts, and published timetable, and work goes on in it |
| TC-37 | With 40 classes, opening a page, saving the board, publishing, and changing hours each read fewer than 700 rows; saving the board writes one |
| TC-38 | H10 to H14, each just inside and just outside; as Sebisanya nothing is refused and each breach is counted; the solver places every block of schools with rules and breaks none that is "Harus"; Cek data names the ones that cannot be kept |
| TC-39 | Rules are checked when saved, never there twice, copied with the term, and follow what is deleted; lessons at the same time move together on the board and come back with one undo |
| TC-40 | Each sample school has the size it says, nothing missing and nobody above their load, and gets a complete timetable without empty periods for its classes; another one replaces it, but never data of the school itself |
| TC-41 | Publishing saves the name with it and refuses an empty one; the proposed name is never one that another timetable has |

Plus: `bun run check` and `bun run test` pass, and each page works at desktop width and at 360 px (the board of all classes needs a wide screen; phones get the view of one class, teacher, or room).
