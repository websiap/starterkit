# Bimbel on the starter: requirements and design

Status: draft; the open decisions were settled by the user on 2026-11-24 (section 9); the kiosk screen was changed the same day from a logged-in admin session to pairing by code (decision 5, section 8.4). Approval covers documents only; implementation, deployment and data import each need the user's go-ahead.

The bimbel app manages a tutoring business (bimbel) with several branches: students, teachers and their quota of students, weekly sessions, teacher attendance by rotating QR code, monthly tuition (SPP) with receipts, branch cash books, and a central view across branches. The reference is [imismaindra/SIMANLES](https://github.com/imismaindra/SIMANLES) (Laravel 13, Livewire, MySQL; an ITATS capstone project, cached by `opensrc path imismaindra/SIMANLES`). Its license is "Academic" and unclear: **read it for behaviour and rules only; never copy its code, views, strings or data.** Everything here is written from our own understanding, in the starter's structure.

The interactive version for Indonesian-speaking stakeholders is [spec-interactive.html](spec-interactive.html), with clickable prototypes in [prototypes/](prototypes/index.html). This file wins on any disagreement. The build order is [PLAN.md](PLAN.md).

## 1. Scope

One business (lembaga) per deployment, with any number of branches (cabang). One singleton Durable Object holds all branches: the reference's benchmark is about 80 students and 12 teachers per branch, far below a single object's limits.

In scope (reference requirement ids in brackets):

- Accounts and roles: central admin, branch admin, teacher, with branch isolation checked on the server [KF-01, KF-02, KF-03, KNF-01, KNF-02].
- Branches: create, edit, deactivate [KF-28].
- Students: registration with a registration fee and an optional discount, search and filters, status (active, on leave, left), archive instead of delete, yearly promotion of the students the admin picks, import by pasting from a spreadsheet [KF-06 to KF-10].
- Teachers: profile, levels they teach (TK, SD, SMP, SMA/SMK), branches they teach at, an optional login account, students assigned to them with a quota (6 by default), and automatic assignment of unassigned students [KF-11 to KF-13, KF-32].
- Schedule: weekly sessions per teacher on the business's lesson days (a setting), with no overlap for the same teacher across branches, nor for the same student; teachers read their week on a phone [KF-14 to KF-16].
- Attendance: a branch screen (kiosk, no login: paired once with a code that a branch admin enters) shows a QR code that changes every 30 seconds; teachers scan it with their phone to check in, then again to check out; branch admins can record attendance by hand (present, permission, sick, absent); daily, 7-day and monthly summaries; teachers see their own history and monthly totals [KF-17 to KF-19, KF-31, KF-33].
- Tuition (SPP): a tariff table per level and class range, monthly bills created once per student and month (idempotent, by hand and automatically on the 1st), payment in full or in installments with one unique sequential receipt number per payment, a printable receipt, a private receipt link sent to the parent through a `wa.me` link, the list of overdue bills [KF-20 to KF-25, KNF-07].
- Cash book: income and expenses per branch and category; tuition payments and registration fees are entered automatically; monthly profit and loss per branch and for all branches [KF-26, KF-27].
- Dashboards for the central admin and the branch admin [KF-04, KF-05].
- Audit log of sensitive changes, read by the central admin [KF-30].
- Backup: the starter's backup, unchanged [KNF-10].

Out of scope unless the user asks: native apps, a payment gateway (payments are recorded by staff), report cards and grades, a WhatsApp or email gateway (messages go through `wa.me` links typed by staff), promotions and discount rules beyond a per-student registration discount (KF-29, "Could"), migrating data from a running database of the reference app, server-generated PDF files.

### Where we deliberately differ from the reference

| Reference behaviour | Here | Why |
|---|---|---|
| `routes/api.php` exposes create, delete, pay and scan with no authentication. | Every API route needs a session and the right role. | Anyone could mark bills paid or delete students. |
| Branch is chosen with `?cabang_id=` and `?role=` query parameters, honoured for teachers too. | The branch comes from the account; only the central admin may pick one, and the server checks it. | A teacher could read another branch. |
| QR token `SIROJU-` + 4 random digits, accepted for 45 s after expiry, stored in a table. | A token derived with HMAC from the branch's secret and the current 30-second window; the current and the previous window are accepted; nothing is stored. | 4 digits are guessable; no table to clean. |
| Receipt number computed from a count of paid bills. | A per-branch, per-month counter written in the same write as the payment. | Two payments at once could get the same number. |
| Teacher's first password is the birth date. | The branch admin sets an initial password; the teacher must change it at first login (starter's `mustChangePassword`). | Birth dates are known to others. |
| Assigning a student does not check the teacher teaches at the student's branch. | It does. | Quota and attendance rules assume it. |
| Missing tariff falls back to amounts hard-coded in the model. | A student without a matching tariff gets no bill; the generator reports "tarif belum diatur" for them. | Silent wrong amounts. |
| PDF receipt rendered by dompdf; Excel import with maatwebsite/excel. | Print page (`window.print()`, "Save as PDF") and the starter's `PasteImport`. | No PHP in Workers; keeps the Worker under the free plan's 3 MB. |
| Payments cannot be corrected. | The central admin can void a receipt with a reason (section 6.5). | Mistakes happen; the history must stay. |
| A bill is paid in one go. | A bill can be paid in installments, one receipt each (section 6.3). | User decision 2026-11-24. |
| Lessons Monday to Saturday, fixed. | Lesson days are a setting (section 5). | User decision 2026-11-24. |

## 2. Roles and access

The starter's core roles stay `admin` and `member`. The app's roles live in the plugin's tables, as in `usecase/resto`:

| Role (code) | UI | Core role | Plugin record |
|---|---|---|---|
| `pusat` | Admin Pusat | `admin` | none: every core admin is central admin |
| `cabang` | Admin Cabang | `member` | `bimbel_staff(user_id, cabang_id)` |
| `guru` | Guru | `member` | `bimbel_teachers.user_id` |

A `member` that is neither (an account not yet linked) sees only "Akun Anda belum ditautkan ke cabang atau guru. Hubungi admin." The plugin's `session` hook gives the browser `{ role, cabangId, teacherId }` for `visible(user)` on sidebar entries; that only hides entries. **Every RPC method resolves the actor again from the user id** (`actorOf(storage, userId)`) and checks access there; a record outside the actor's reach answers like a missing one (404).

| Area | Pusat | Cabang | Guru |
|---|---|---|---|
| Dashboard | all branches + per branch | own branch | own day (check-in state, today's sessions) |
| Students | all, write in any branch | own branch | names and class of own students only |
| Teachers, assignment | all | teachers of own branch | own profile |
| Schedule | all | own branch | own week |
| Kiosk devices (pair, list, revoke) | any branch | own branch | none |
| Scan | none | none | yes |
| Attendance summaries | all | own branch | own history |
| SPP, cash book | all | own branch | **none** (403 from the server, entries hidden) |
| Tariffs, branches, settings, audit log, users, backup | yes | none | none |

A teacher who teaches at several branches belongs to each through `bimbel_teacher_branches`; a branch admin manages a teacher's profile only if the teacher teaches at the admin's branch, and assigns them only students of that branch.

Everyone signs in with a username and password through the starter's login (decision 1 in section 9); there is no email login. A teacher's username defaults to the employee number. Branch admin and teacher accounts are created from the plugin's pages, through the starter's `insertAccount` with `mustChangePassword`.

The central admin works with a branch picker in the top bar ("Semua cabang" or one branch), kept in the URL (`?cabang=<id>`). Pages that write (register a student, pay a bill) need one branch selected. Branch admins and teachers never see the picker.

## 3. Data model

All tables start with `bimbel_`. Ids are `INTEGER PRIMARY KEY`. Money is an integer number of rupiah (no decimals), sent over HTTP as a JSON number (amounts stay far below 2^53). Dates are `TEXT` `YYYY-MM-DD` in the business timezone (setting `bimbel.timezone`, default `Asia/Jakarta`); instants are `TEXT` ISO UTC; times of day are minutes after midnight (`INTEGER`).

| Table | Columns and constraints |
|---|---|
| `branches` | `id`, `code` unique (2–12 uppercase letters/digits, used in receipt numbers), `name`, `address`, `active` (0/1), `qr_secret` (32 random bytes, hex), `created_at`. A branch is never deleted. |
| `staff` | `user_id` PK → `users` (cascade), `branch_id` → `branches`. One branch per branch admin. |
| `teachers` | `id`, `user_id` unique nullable → `users` (set null), `name`, `phone`, `employee_no` unique nullable, `birth_date`, `address`, `active`. |
| `teacher_levels` | `(teacher_id, level)` PK; `level` in `TK`, `SD`, `SMP`, `SMA`. |
| `teacher_branches` | `(teacher_id, branch_id)` PK. |
| `students` | `id`, `branch_id`, `name`, `birth_place`, `birth_date`, `address`, `parent_name`, `parent_phone` (digits, `62…`), `grade` (0 = TK, 1–12), `teacher_id` nullable → `teachers`, `status` in `aktif`, `cuti`, `keluar`, `archived_at` nullable, `registered_on`, `created_at`. Level is derived from `grade` (0 TK, 1–6 SD, 7–9 SMP, 10–12 SMA), never stored. Index `(branch_id, archived_at, status)`. |
| `promotions` | `(branch_id, school_year)` PK, `done_at`, `promoted`, `graduated`, `unassigned`. The running totals of the yearly promotion of a branch in a school year (`2026/2027`); they grow with each run. |
| `student_promotions` | `(student_id, school_year)` PK, `graduated`, `at`. Who has already moved up in a school year: a student moves at most once per school year. |
| `sessions` | `id`, `branch_id`, `teacher_id`, `student_id` nullable, `weekday` 1–7 (Monday = 1), `start_min`, `end_min` (`start_min < end_min`). Index `(teacher_id, weekday)`, `(student_id, weekday)`. |
| `attendance` | `id`, `teacher_id`, `branch_id`, `date`, `check_in_at`, `check_out_at`, `status` in `hadir`, `izin`, `sakit`, `alpa`, `note`, `method` in `qr`, `manual`, `recorded_by` (user id). Unique `(teacher_id, date)`. |
| `tariffs` | `id`, `level`, `grade_min`, `grade_max`, `amount` > 0, `valid_from` (first day of a month). No two rows of a level with the same `valid_from` overlap in grade range. Rows are never edited once used by a bill; a change adds a row with a later `valid_from`. |
| `bills` | `id`, `branch_id`, `student_id`, `year`, `month`, `amount`, `paid` (sum of its non-voided receipts, kept in the same write), `tariff_id`, `status` in `belum_bayar`, `sebagian`, `lunas`, `batal`, `cancel_reason`, `created_at`. Unique `(student_id, year, month)`. `0 <= paid <= amount`; status follows `paid` (0 → `belum_bayar`, between → `sebagian`, equal → `lunas`) unless `batal`. |
| `receipts` | `id`, `bill_id`, `branch_id`, `number` unique (`KW/<code>/<yyyy>/<mm>/<nnnn>`), `token` unique (22-char random, for the public link), `payer_name`, `paid_on`, `method` in `tunai`, `transfer`, `amount` > 0 (what this payment received), `recorded_by`, `sent_at` nullable, `voided_at` nullable, `void_reason`. A bill has any number of receipts (installments). |
| `receipt_counters` | `(branch_id, year, month)` PK, `last` integer. |
| `cash` | `id`, `branch_id`, `date`, `type` in `masuk`, `keluar`, `category`, `amount` > 0, `note`, `source` in `manual`, `spp`, `pendaftaran`, `source_id` nullable, `voided_at` nullable, `recorded_by`. Index `(branch_id, date)`. |
| `kiosks` | `id`, `branch_id` → `branches`, `name`, `token_hash` unique (SHA-256 of the screen's cookie secret, hex), `approved_by` nullable → `users` (set null), `created_at`, `last_seen_at` nullable, `revoked_at` nullable. A device is never deleted; revoking sets `revoked_at`. |
| `kiosk_pairings` | `token_hash` PK, `code` unique (8 characters), `agent` (browser and system, from the User-Agent, at most 120 characters), `created_at`, `expires_at` (10 minutes after `created_at`). Short-lived: **rowless** (left out of backups). |
| `audit` | `id`, `at`, `user_id`, `username` (snapshot), `branch_id` nullable, `action`, `detail` (JSON). Append only. |

Settings (`src/features/bimbel/settings.ts`, starter settings engine): `bimbel.businessName` ("Lembaga Bimbingan Belajar"), `bimbel.receiptFooter` (text), `bimbel.registrationFee` (100000), `bimbel.teacherQuota` (6, 1–20), `bimbel.qrWindowSeconds` (30, 15–120), `bimbel.timezone` (`Asia/Jakarta`), `bimbel.autoBilling` (on/off, default on), `bimbel.billingDay` (day of the month for automatic bills, 1–28, default 1), `bimbel.weekdays` (lesson days, a set of 1–7, Monday = 1; default Monday to Saturday). None of them is a secret. Three of them (`weekdays`, `autoBilling`, `billingDay`) are hidden from the starter's settings form and API, because changing them needs a check against other data (a lesson day with sessions cannot be turned off; saving the billing setting reschedules the alarm): the Jadwal page (`PUT /api/bimbel/lesson-days`) and the SPP page (`PUT /api/bimbel/billing`) write them.

`rowlessTables`: `kiosk_pairings` only (pending requests live for minutes; after a restore a screen simply asks for a new code). Every other table belongs in backups. QR tokens are not stored.

## 4. Students and teachers

### 4.1 Registration

`bimbelRegisterStudent` writes in one `write(...)`: the student (status `aktif`), a cash entry `masuk`, category `Pendaftaran`, amount `registrationFee − discount` (discount between 0 and the fee; no entry when the result is 0), and the bill of the current month if a tariff matches. The form takes grade, not level; the level shown is derived. Required: name, birth date, parent name, parent phone, grade. A phone is normalized to digits with `0…` → `62…`; 9 to 15 digits.

### 4.2 Status, archive, edit

- `cuti` keeps the teacher; `keluar` removes the teacher (frees the slot) and removes the student's sessions.
- Back to `aktif` from `cuti` keeps the teacher only if the quota still allows it; otherwise the teacher is removed and the answer says so.
- Archive (`Arsipkan`) sets `archived_at`; archived students leave lists, counts and billing, but their bills, receipts and cash entries stay. Restore is possible. There is no hard delete.
- Changing the grade re-checks the teacher's levels; a teacher who does not teach the new level is removed, with a notice.

### 4.3 Yearly promotion

`Kenaikan kelas` for one branch (the central admin may run it per branch). The dialog lists the active, non-archived students of the branch who have not yet moved up in the current school year, each with what would happen (`Kelas 3 → 4`, `Kelas 12 → lulus`, teacher dropped), and **nothing is selected at the start: the admin picks the students** (all, none, or by name search). Only the picked students are promoted: each gains one grade; grade 12 becomes `keluar` (graduated) and loses the teacher and sessions; a student whose new level is not taught by the current teacher loses the teacher. Students who are not picked, and students on leave, stay as they are. A branch can run the promotion several times in a school year (for the ones left out), but a student moves at most once per school year (`student_promotions`); a picked student who no longer qualifies (left, archived, on leave, another branch, already moved) is skipped and named in the answer.

### 4.4 Assignment and quota

A teacher can take a student when all hold, checked in the same write that assigns:

1. the teacher is active and teaches at the student's branch;
2. the teacher teaches the student's level;
3. the teacher has fewer than `teacherQuota` students that are `aktif` and not archived (the student being assigned is not counted twice).

Errors: "Guru <nama> tidak mengajar jenjang <SD>.", "Kuota guru <nama> sudah penuh (6 siswa aktif).", "Guru <nama> tidak mengajar di cabang ini." Batch assignment assigns what it can and returns one line per student it could not.

Automatic assignment (`Bagi otomatis`) for one branch: unassigned active students, in the order SMA, SMP, TK, SD (scarcer levels first), each to the eligible teacher with the fewest students (ties by name). The dialog first shows the proposed list (a read), then applies it (a write that re-checks every rule and skips rows that no longer hold).

### 4.5 Teacher accounts

A teacher record exists without an account. `Buat akun` creates a `member` with a username (default: the employee number, lowercased) and an initial password, then links it. Deactivating a teacher removes their students' assignment, keeps history, and deactivates the linked account through the starter. When an admin deletes the account, `userDeleted` is not needed: the foreign key sets `user_id` to null.

### 4.6 Import

Students and teachers can be pasted from a spreadsheet (`PasteImport`): map columns, check every cell, save all or nothing. Imported students get no registration fee entry and no bill (they are existing students); the import is one audit row with the count.

## 5. Schedule

A session is a weekly slot: branch, teacher, optional student, weekday, start, end. Rules, checked in the write:

- the weekday is one of the lesson days (`bimbel.weekdays`); turning a day off is refused while sessions remain on it ("Masih ada sesi di hari Minggu. Pindahkan atau hapus sesinya dulu.");

- start before end, both within 06:00–22:00;
- the teacher teaches at the branch; the student (if any) belongs to the branch and is active;
- no other session of the same teacher overlaps on the same weekday, in any branch: "Jadwal bentrok: <guru> sudah mengajar <Senin 15.00–16.30> di <Cabang X>.";
- no other session of the same student overlaps on that weekday.

Overlap is `a.start < b.end && b.start < a.end` (touching ends are allowed). The schedule page shows a grid of the lesson days per branch, filterable by teacher; a teacher sees their own week across branches, today first.

## 6. Tuition (SPP)

### 6.1 Tariffs

The central admin edits a matrix: per level, class ranges and an amount, valid from a month. The rate for a student and period is the row of the student's level whose range contains the grade and whose `valid_from` is the latest one not after the period's first day. Default rows on first start: none (the admin fills them during setup; the dashboard warns while a level has no tariff).

### 6.2 Monthly bills

`bimbelGenerateBills(branchId | all, year, month)` inserts one bill per active, non-archived student with `INSERT … ON CONFLICT(student_id, year, month) DO NOTHING`. Running it twice creates nothing the second time. It returns `{ created, existing, noTariff: [names] }`. Students on leave get no bill for that month. Bills are created for the current or past months only.

Automatic run (decision 8): the central admin turns it on or off (`autoBilling`) and picks the day of the month (`billingDay`, 1–28 so that every month has it). When on, the plugin's `alarm` hook runs on that day at 00:10 in the business timezone, generates the current month's bills for every active branch, writes one audit row, and schedules the next month's run. Saving the setting reschedules: this month's day if it has not passed and this month has not been generated yet, else next month's; turning it off clears the alarm. The alarm is also armed by the first write after a deploy (`init` may not write) and by `bimbelGenerateBills`; a missed run is caught up at the next alarm because the generator is idempotent. With automatic billing off, bills are made only with the `Buat tagihan` button; students registered during the month still get the current month's bill at registration either way.

A bill can be cancelled (`batal`, with a reason) while nothing has been paid on it, for a student who did not attend that month.

### 6.3 Payment and receipt

`bimbelPay(studentId, { payerName, paidOn, method, lines: [{ billId, amount }] })` in one write. For each line: the bill belongs to the student and is `belum_bayar` or `sebagian` (else "Tagihan ini sudah lunas." or "Tagihan dibatalkan."); `1 <= amount <= amount − paid` ("Nominal harus antara Rp 1 dan sisa tagihan."); the counter `(branch, year and month of paidOn)` is incremented; a receipt is inserted with number `KW/<CODE>/<yyyy>/<mm>/<nnnn>`, a random token and the line's amount; `paid` grows by the amount and the status follows it (`sebagian` or `lunas`); a cash entry `masuk`, category `SPP`, source `spp`, of the amount received is added. If any line fails, nothing is written.

Installments (decision 3): any amount up to what is left, any number of times, no schedule and no minimum. The pay sheet lists the student's open months with what is left on each, prefilled with that amount; lowering it makes the payment an installment. Several months can be paid at once: one receipt per month paid.

### 6.4 Receipt page and WhatsApp

- `/app/spp/kwitansi/:id`: printable receipt (business name, branch, number, student, period, amount in figures and words, payer, date, method, recorder, footer). For an installment it also shows "cicilan ke-n", the bill's amount, the total paid up to this receipt and what was left after it. Print CSS for A5 and 80 mm thermal paper.
- `/k/:token` (public page, `noindex`, `no-store`): the same receipt, read-only, without internal ids. A voided receipt shows "Kwitansi ini telah dibatalkan."
- `Kirim WA` opens `https://wa.me/<parent_phone>?text=…` with the business name, student, period, amount received, what is left (for an installment), receipt number and the `/k/:token` link, then marks `sent_at`. An unpaid bill offers a reminder text instead. No message is sent by the server.

### 6.5 Voiding a payment

The central admin voids a receipt with a reason: `voided_at` is set, the receipt's amount is taken off the bill's `paid` and the status follows (`lunas` may become `sebagian` or `belum_bayar`), the cash entry is voided (kept, shown struck through, left out of totals), one audit row is written. The number is never reused.

### 6.6 Overdue

`Tunggakan`: bills of months before the current one that are `belum_bayar` or `sebagian`, grouped by student with what is left in total and the oldest month, with a reminder `wa.me` button.

## 7. Cash book

- Manual entries: date, type, category (free text, suggestions from categories used in the branch), amount > 0 (the form refuses 0 and negatives), note. Editable and voidable by the branch admin within the same month, by the central admin at any time; each change is audited.
- Automatic entries (`spp`, `pendaftaran`) are changed only through their source (voiding the receipt).
- Monthly report: total income, total expense, net, per category, the list of entries; the central admin also sees all branches side by side and combined. Totals equal the sum of the listed non-voided entries (reference test TC-13).

## 8. Attendance by QR

### 8.1 Token

For branch `b` at time `t`: `w = floor(t / qrWindowSeconds)`; `token = base32(HMAC-SHA256(qr_secret_b, "<b>:<w>"))[0..10]`; the six-digit code typed by hand is `decimal(HMAC(…)) mod 10^6` of the same window. The kiosk shows a QR of `https://<host>/app/presensi/scan?b=<b>&t=<token>` (so a phone's camera app opens the scan page too) and the six-digit code, refreshes when the window changes, and shows a countdown. The server accepts windows `w` and `w − 1`. Comparisons are constant-time. `qr_secret` is regenerated by the central admin with `Ganti rahasia QR` (for a leaked screen).

The kiosk page is `/kiosk`, a public page with no session: the screen is identified by a paired device cookie (section 8.4). Once paired it asks the server for the token every window (`bimbelKioskState`, which also returns today's counts), so the secret never reaches the browser.

### 8.2 Scan

`bimbelScan(userId, b, token | code)`: the actor is a teacher linked to the account, active, teaching at branch `b`; the token is valid for `b`; then, in one write on today's row (`(teacher, date)` unique):

- no row or no check-in → check-in (`hadir`, `qr`);
- check-in less than 60 s ago → refused: "Anda baru saja absen datang pukul 07.58. Absen pulang setelah selesai mengajar.";
- check-in without check-out → check-out;
- both → refused: "Absensi hari ini sudah lengkap (datang 07.58, pulang 12.03).";
- a manual `izin`/`sakit`/`alpa` row for today → refused: "Hari ini tercatat izin. Hubungi admin cabang."

Check-in and check-out may be at different branches; the row keeps the check-in branch. The scan page uses the camera (`getUserMedia` + `jsQR` loaded lazily, pinned version) with a field for the six-digit code as fallback, and shows the result in large text.

### 8.3 Manual entry and summaries

The branch admin records or corrects a day for a teacher of the branch: status, times, note (method `manual`, audited). Summaries: today (scheduled teachers, arrived, left, teaching now, permission/sick/absent, not yet arrived), last 7 days, and a month table (days present, permission, sick, absent, average hours). A teacher sees their month: totals and one line per day.

"Scheduled today" = teachers with a session at the branch on today's weekday; when none, all active teachers of the branch.

### 8.4 Kiosk devices

A kiosk is a screen at a branch that shows the QR. It has no account and no password. It becomes a kiosk once, by pairing:

1. The screen opens the public page `/kiosk`, which calls `GET /api/kiosk/state`. The route reads the cookie `bimbel_kiosk`; with no cookie, or one the server does not know (revoked, or a request that expired), the answer is `{ status: 'new' }` and the page calls `POST /api/kiosk/pair`.
2. The Worker makes 32 random bytes, sets them in the cookie (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, 400 days) and calls `bimbelKioskPair(tokenHash, agent)` with their SHA-256. The method deletes expired requests, refuses with 429 ("Terlalu banyak permintaan pemasangan. Coba lagi beberapa menit lagi.") when 100 are pending, then stores a `kiosk_pairings` row with a new code of 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no `0`/`O`, `1`/`I`/`L`) and returns the code and its expiry. Every call makes a new secret; a secret is never reused.
3. The page shows the code as `XXXX-XXXX` with a countdown and asks for the state every 3 seconds. When the request expires the state is `new` again and the page asks for another code.
4. A branch admin (the central admin: any branch, picked in the dialog) opens Presensi guru, tab Perangkat kiosk, and chooses `Pasangkan perangkat`: types the code, names the device ("Meja depan"). While typing, `bimbelKioskLookup(userId, code)` (a read) shows the browser and system and the time the code appeared, to compare with the screen. `bimbelKioskApprove(userId, code, branchId, name)` then, in one write: checks the actor (`cabang` only for the own branch, `pusat` for any; others get 403), finds the unexpired request by its code (typed in any case, dashes and spaces ignored; else 404 "Kode tidak ditemukan atau sudah kedaluwarsa."), checks the branch is active, inserts the `kiosks` row with the request's `token_hash`, deletes the request and writes an audit row (`Kiosk dipasangkan`).
5. The screen's next state call finds its hash in `kiosks`, and the page shows the QR.

`bimbelKioskState(tokenHash)` answers one of `{ status: 'new' }`, `{ status: 'pending', code, expiresAt }`, `{ status: 'branch_inactive' }`, or `{ status: 'paired', device, branch, token, code, windowEndsAt, counts, today }` (the token, the six-digit code and today's counts of section 8.1; the branch secret is never returned). A paired screen asks once per window. The method sits in `write(...)` because it moves `last_seen_at`, at most once a minute; a hash it does not know writes nothing. The cookie opens only this call: it is not a session and no other route accepts it.

Revoking: `bimbelKioskRevoke(userId, id)` sets `revoked_at` and writes an audit row (`Kiosk dicabut`); a branch admin revoking another branch's device gets 404. The screen notices at its next state call (one window at most), gets `new` and shows a new code. `bimbelKioskList(userId)` (a read) gives the actor's devices: name, branch, who paired it, when, last seen, status.

What this does not stop: whoever holds a paired cookie can read the current QR from far away and pass it to a teacher who is not at the branch. The cookie is `HttpOnly` and never leaves the screen's browser, the list shows when each screen was last seen, and a lost or moved screen is revoked at once; `Ganti rahasia QR` is not needed for that. Decision 6 stays: the rotating QR is the proof of presence.

## 9. Decisions (user, 2026-11-24)

1. **Sign-in**: username for everyone (teachers get their employee number by default). No email login.
2. **Parent phone visible to teachers**: no.
3. **Partial payments (cicilan)**: yes, any amount up to what is left, one receipt per payment (section 6.3).
4. **Lesson days**: a setting (`bimbel.weekdays`), default Monday to Saturday (section 5).
5. **Kiosk device**: no login. The screen opens `/kiosk`, shows a pairing code, and a branch admin enters it (section 8.4). Changed on 2026-11-24 from "logged in as the branch admin", after the user preferred a screen that needs no password and can be revoked on its own.
6. **Geofence or selfie on scan**: no; the 30-second QR is the proof of presence.
7. **Data**: a fresh start with demo data from `bun run seed`; no import from a running database of the reference app.
8. **Automatic bills**: on or off, on a chosen day of the month (1–28), both set by the central admin (section 6.2).

## 10. Acceptance

The reference's test cases, adapted, are acceptance tests (Vitest in workerd, through `call()` and RPC):

| Id | Check |
|---|---|
| TC-01/02 | Correct and wrong password (starter). |
| TC-03 | A branch admin opening tariffs or settings gets 403. |
| TC-04/05 | A student is saved in the admin's branch; missing required fields return 400 with field errors and save nothing. |
| TC-06/07 | Assigning to a full teacher or a teacher without the level is refused. |
| TC-08 | An overlapping session of the same teacher, in another branch, is refused. |
| TC-09 | Generating bills twice for a month creates no duplicate. |
| TC-10/11 | Paying sets `lunas` with a unique receipt number and one cash entry; paying again is refused. Paying less sets `sebagian`; installments up to the amount make it `lunas`; an amount above what is left, or 0, is refused and writes nothing. |
| TC-12 | A cash entry of 0 or a negative amount is refused. |
| TC-13 | Report totals equal the sum of the period's entries. |
| TC-14 | An expired token (window `w − 2`) is refused. |
| TC-15 | A teacher calling any SPP or cash route gets 403; a teacher's session never lists another branch. |
| TC-16 | Kiosk pairing: a screen with no cookie gets `new`, then `pending` with a code; after the admin enters the code the next state is `paired` and its token is accepted by `bimbelScan` for that branch only. A wrong, expired or already used code is refused and pairs nothing; a branch admin cannot pair for, list or revoke another branch's device (403 or 404); a teacher or unlinked `member` cannot pair; a revoked device gets `new` and its old cookie never works again; the 101st pending request is refused; no answer contains `qr_secret`. |

Plus: the alarm generates on the configured day and not when automatic billing is off, and saving the setting reschedules it; a session on a day that is not a lesson day is refused, and so is turning off a day that still has sessions; branch isolation for every list and detail (another branch's id answers 404), the quota under a batch assignment, a student moves up at most once per school year and only when picked, a voided receipt (full or installment) recomputes the bill's paid amount and status and leaves cash totals right, receipt numbers stay unique and gapless per branch and month, the public receipt shows no internal ids, and every write method is wrapped in `write(...)` (starter test).
