# Bimbel on the starter: requirements and design

Status: approved by the user on 2026-12-23. Phase A of the new payment model is built and released (`bimbel/v0.3.0`), like everything before it. Phase B, the parts marked (B), was approved by the user on 2026-12-24 with its prototype (decisions 16–22) and is released (`bimbel/v0.4.0`). Phase C, marked (C), was approved by the user on 2026-12-24 with its prototype (decisions 23–28) and is released (`bimbel/v0.5.0`). Approval covers the document; release and deployment each need the user's go-ahead.

The bimbel app manages a tutoring business (bimbel) with several branches: students, teachers and their quota of students, weekly sessions, teacher attendance by rotating QR code, programs with their fees (monthly tuition, instalments, session packages, visits), invoices and receipts, branch cash books, and a central view across branches. The reference is [imismaindra/SIMANLES](https://github.com/imismaindra/SIMANLES) (Laravel 13, Livewire, MySQL; an ITATS capstone project, cached by `opensrc path imismaindra/SIMANLES`). Its license is "Academic" and unclear: **read it for behaviour and rules only; never copy its code, views, strings or data.** Everything here is written from our own understanding, in the starter's structure.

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
- Programs and fees: programs with fee items (one-time, recurring, instalments; later session packages and per visit), enrollments that keep the price they started with, invoices with several lines issued once per period (by hand and automatically), payment in full or in part with one unique sequential receipt number per payment, a printable receipt, a private receipt link sent to the parent through a `wa.me` link, overdue invoices [KF-20 to KF-25, KNF-07].
- Discounts, leave, a money balance per student, credit notes and refunds, an optional check of incoming transfers with a unique code, and an optional late fee [KF-29].
- Student attendance, feeding session packages and per-visit billing.
- Cash book: income and expenses per branch and category; payments and refunds are entered automatically; monthly profit and loss per branch and for all branches [KF-26, KF-27].
- Dashboards for the central admin and the branch admin [KF-04, KF-05].
- Audit log of sensitive changes, read by the central admin [KF-30].
- Backup: the starter's backup, unchanged [KNF-10].

Out of scope unless the user asks: native apps, a payment gateway (payments are recorded by staff), report cards and grades, a WhatsApp or email gateway (messages go through `wa.me` links typed by staff), a portal for parents, photos of transfer proofs, blocking access for late payers (decision 17), spreading revenue over months, moving a student to another branch, migrating data from a running database of the reference app, server-generated PDF files.

### Where we deliberately differ from the reference

| Reference behaviour | Here | Why |
|---|---|---|
| `routes/api.php` exposes create, delete, pay and scan with no authentication. | Every API route needs a session and the right role. | Anyone could mark bills paid or delete students. |
| Branch is chosen with `?cabang_id=` and `?role=` query parameters, honoured for teachers too. | The branch comes from the account; only the central admin may pick one, and the server checks it. | A teacher could read another branch. |
| QR token `SIROJU-` + 4 random digits, accepted for 45 s after expiry, stored in a table. | A token derived with HMAC from the branch's secret and the current 30-second window; the current and the previous window are accepted; nothing is stored. | 4 digits are guessable; no table to clean. |
| Receipt number computed from a count of paid bills. | A per-branch, per-month counter written in the same write as the payment. | Two payments at once could get the same number. |
| Teacher's first password is the birth date. | The branch admin sets an initial password; the teacher must change it at first login (starter's `mustChangePassword`). | Birth dates are known to others. |
| Assigning a student does not check the teacher teaches at the student's branch. | It does. | Quota and attendance rules assume it. |
| Missing tariff falls back to amounts hard-coded in the model. | A fee without a matching price is not billed; the generator reports "harga belum diatur" with the student's name. | Silent wrong amounts. |
| PDF receipt rendered by dompdf; Excel import with maatwebsite/excel. | Print page (`window.print()`, "Save as PDF") and the starter's `PasteImport`. | No PHP in Workers; keeps the Worker under the free plan's 3 MB. |
| Payments cannot be corrected. | The central admin can void a receipt with a reason (section 6.8). | Mistakes happen; the history must stay. |
| A bill is paid in one go. | An invoice can be paid in parts, one receipt each (section 6.6). | User decision 2026-11-24. |
| Lessons Monday to Saturday, fixed. | Lesson days are a setting (section 5). | User decision 2026-11-24. |

The payment design of 2026-12-23 ("Spec Pembayaran Bimbel", the user's, written for a generic SQLite app) is fitted here. Where section 6 differs from it:

| Design | Here | Why |
|---|---|---|
| A fee item has one amount. | A price list per grade range and month. | The tariff matrix already works that way. |
| `bill_ahead_days` per item. | Everything due in a month is issued on `billingDay`. | The setting and its alarm exist; one run a month. |
| A separate table of billing plans. | Plan type and parameters on the fee item. | Nothing else would share a plan. |
| Status `draft` for invoices. | None; an invoice is issued when it is made. | No screen needs a draft. |
| One `credit_ledger` for money and sessions; session balance = `SUM(delta)`. | A money ledger, and lots with their own expiry. | A sum cannot know which sessions expired (section 6.15). |
| Refund as a payment with `kind = 'refund'` and a policy per program. | A credit note, then a payout from the balance, by hand. | One way for money to leave; no policy to configure. |
| Allocations to invoices. | Allocations to invoice lines. | The cash book is per category; a package is granted when its own line is settled. |
| The unique code on the payment; late fees keyed with a null fee id; next period found by counting. | Transfer requests (6.12); `late_of` unique (6.13); keys from the calendar (6.3). | Gaps found while fitting it in. |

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
| Enrollments, invoices, payments, cash book; verifying or rejecting transfers, using a balance, leave, attaching a discount, waiving a late fee (B) | all | own branch | **none** (403 from the server, entries hidden) |
| Voiding a receipt; credit notes, undoing a use of balance, refunds, and voiding either (B) | yes | none (403) | none |
| Student attendance, sessions left and owed (C) | all | own branch, any past day | own students, up to 7 days back, never an amount in rupiah |
| Programs and prices, the list of discounts (B), branches, settings, audit log, users, backup | yes | none (branch admins read the programs of their branch to enroll) | none |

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
| `programs` | `id`, `branch_id` nullable (null = all branches), `name`, `active`. |
| `fee_items` | `id`, `program_id`, `name`, `category`, `plan_type` in `one_time`, `recurring`, `installment`, `credit`, `usage`, `params` (JSON, section 6.3), `required`, `active`, `sort`. |
| `fee_prices` | `id`, `fee_item_id`, `grade_min`, `grade_max`, `amount` >= 0, `valid_from` (first day of a month). Replaces `tariffs`. |
| `enrollments` | `id`, `student_id`, `program_id`, `branch_id`, `start_on`, `end_on` nullable, `status` in `aktif`, `selesai`, `berhenti`. Unique `(student_id, program_id)` while `aktif`. |
| `enrollment_fees` | `id`, `enrollment_id`, `fee_item_id`, the copied `amount` (null = no price yet), `next_amount` and `next_from` (a month; both null unless a new price was applied, section 6.2), `plan_type` and `params`, `waived` (remaining instalments dropped). Unique `(enrollment_id, fee_item_id)`. |
| `invoices` | `id`, `number` unique, `branch_id`, `student_id`, `issued_on`, `due_on`, `total` >= 0, `paid`, `owed`, `voided_at`, `void_reason`, `created_at`; (B) `late_of` nullable, unique. `paid + owed <= total`: the rest was credited. Partial index `(due_on)` where `owed > 0`. Replaces `bills`. |
| `invoice_lines` | `id`, `invoice_id`, `enrollment_fee_id`, `period_key`, `category`, `description`, `qty`, `unit_price`, `discount`, `amount` >= 0, `holds_period`; (C) `sessions` nullable: how many sessions a package line grants once it is settled. Unique `(enrollment_fee_id, period_key)` while `holds_period`. Fee id and key are both set or both null; both null only on a late fee invoice, which `late_of` keeps unique. |
| `invoice_counters` | `(branch_id, year)` PK, `last`. |
| `payments` | `id`, `branch_id`, `student_id`, `number` and `token` (22 characters) unique, both null until received, `payer_name`, `paid_on`, `method` in `tunai`, `transfer`, `amount` > 0, `status` in `diterima`, `menunggu`, `ditolak`, `recorded_by`, `sent_at`, `voided_at`, `void_reason`; (B) `plan` (JSON: amounts chosen while waiting), `request_id`, `verified_by`, `verified_at`, `reject_reason`. The receipt is a payment that is `diterima`. Replaces `receipts`. |
| `allocations` | `id`, `line_id`, `amount` > 0, `payment_id`, `voided_at`; (B) `balance_id`. Exactly one of the two sources is set. |
| `receipt_counters` | `(branch_id, year, month)` PK, `last` integer. |
| `cash` | `id`, `branch_id`, `date`, `type` in `masuk`, `keluar`, `category`, `amount` > 0, `note`, `source` in `manual`, `pembayaran`, `pengembalian`, `pendaftaran` (only entries from before phase A), `source_id` nullable, `voided_at` nullable, `recorded_by`. Index `(branch_id, date)`, `(source, source_id)`. |
| `discounts` (B) | `id`, `name` unique, `kind` in `percent`, `fixed`, `value` (1–100 for a percent, else > 0), `active`. |
| `enrollment_fee_discounts` (B) | `id`, `enrollment_fee_id`, `discount_id`, the copied `name`, `kind` and `value`, `valid_from` and `valid_to` (months; the last one nullable). |
| `enrollment_pauses` (B) | `id`, `enrollment_id`, `from_on`, `to_on` nullable (the last day of the leave). At most one open per enrollment. |
| `balance` (B) | `id`, `student_id`, `branch_id`, `delta` <> 0, `kind` in `lebih`, `nota`, `pakai`, `kembali`, `batal`, `payment_id` or `credit_note_id` nullable, `undoes` nullable and unique (the row a `batal` row reverses), `note`, `recorded_by` (null for the automatic use), `at`. Append only: undoing adds the opposite row. Index `(student_id)`. |
| `credit_notes` (B) | `id`, `line_id` not null, `amount` > 0, `to_balance` (0 to `amount`), (C) `sessions` (default 0: unused sessions of a package it cancels), `reason`, `recorded_by`, `at`, `voided_at`, `void_reason`. |
| `transfer_requests`, `transfer_request_invoices` (B) | `id`, `branch_id`, `student_id`, `amount`, `code` 1–999 nullable, `payable`, `status` in `terbuka`, `terpakai`, `batal`, `kedaluwarsa`, `sent_on`, `expires_on`; and the invoices with the amount asked. Unique `(payable)` while `terbuka` and with a code. |
| `student_attendance` (C) | `id`, `branch_id`, `enrollment_id`, `date`, `start_min`, `status` in `hadir`, `izin`, `alpa`, `teacher_id` nullable, `note`, `lot_id` nullable (the package that covers it), `owed` 0 or 1 (it takes a session and no package covers it; never both), `billed_line_id` nullable, `recorded_by`. Unique `(enrollment_id, date, start_min)`. Index `(branch_id, date)`; partial indexes on unbilled, on owed and on covered rows. Not `attendance`, which is the teachers'. |
| `session_lots` (C) | `id`, `line_id` unique, `enrollment_id`, `granted_on`, `expires_on` nullable, `free`. Exists while its line is settled. `free` is the `sessions` of its line, less those of the live credit notes on that line, less the lessons it covers. |
| `kiosks` | `id`, `branch_id` → `branches`, `name`, `token_hash` unique (SHA-256 of the screen's cookie secret, hex), `approved_by` nullable → `users` (set null), `created_at`, `last_seen_at` nullable, `revoked_at` nullable. A device is never deleted; revoking sets `revoked_at`. |
| `kiosk_pairings` | `token_hash` PK, `code` unique (8 characters), `agent` (browser and system, from the User-Agent, at most 120 characters), `created_at`, `expires_at` (10 minutes after `created_at`). Short-lived: **rowless** (left out of backups). |
| `audit` | `id`, `at`, `user_id`, `username` (snapshot), `branch_id` nullable, `action`, `detail` (JSON). Append only. |

Settings (`src/features/bimbel/settings.ts`, starter settings engine): `bimbel.businessName` ("Lembaga Bimbingan Belajar"), `bimbel.receiptFooter` (text), `bimbel.teacherQuota` (6, 1–20), `bimbel.qrWindowSeconds` (30, 15–120), `bimbel.timezone` (`Asia/Jakarta`), `bimbel.autoBilling` (on/off, default on), `bimbel.billingDay` (day of the month for automatic bills, 1–28, default 1), `bimbel.weekdays` (lesson days, a set of 1–7, Monday = 1; default Monday to Saturday). `bimbel.rounding` (1, 100, 500 or 1000; default 1000). Phase B adds `bimbel.verifyTransfers` (off), `bimbel.transferInfo` (text), `bimbel.uniqueCode` (on), `bimbel.uniqueCodePolicy` (`pendapatan` or `saldo`; default `pendapatan`), `bimbel.autoApplyBalance` (on), `bimbel.lateFee` (0), `bimbel.graceDays` (7, 0–60) and `bimbel.lateFeeSince` (the day the late fee was turned on; empty while it is off). `bimbel.registrationFee` is replaced by a price of the fee item `Pendaftaran`. None of them is a secret. Some (`weekdays`, `autoBilling`, `billingDay`, and all those of phase B) are hidden from the starter's settings form and API, because changing them needs a check against other data (a lesson day with sessions cannot be turned off; saving the billing setting or the late fee reschedules the alarm; a unique code needs an account to transfer to): the Jadwal page (`PUT /api/bimbel/lesson-days`) and the Tagihan page (`PUT /api/bimbel/billing`, and for phase B `PUT /api/bimbel/payment-rules`, the dialog `Transfer & denda`) write them. In the prototype these dialogs are tabs of `Cabang & pengaturan`.

`rowlessTables`: `kiosk_pairings` only (pending requests live for minutes; after a restore a screen simply asks for a new code). Every other table belongs in backups. QR tokens are not stored.

## 4. Students and teachers

### 4.1 Registration

`bimbelRegisterStudent` writes in one `write(...)`: the student (status `aktif`), an enrollment in the chosen program (section 6.2; the only one is preselected) with the invoices due from the start, and, when `Biaya awal langsung dibayar, termasuk DP` (with `dan paket pertama` when a package is chosen) is on (the default), one payment of the one-time fees and the DP of an instalment plan ((C) and the first session package, decision 28), with its receipt and a cash entry per category. The one-off registration discount (0 to the sum of the one-time fees: "Diskon melebihi biaya pendaftaran.") lowers those lines. A student can also be saved without a program. The form takes grade, not level; the level shown is derived. Required: name, birth date, parent name, parent phone, grade. A phone is normalized to digits with `0…` → `62…`; 9 to 15 digits.

### 4.2 Status, archive, edit

- `cuti` keeps the teacher; `keluar` removes the teacher (frees the slot), removes the student's sessions and stops the enrollments (section 6.2). Back from `keluar`, the student is enrolled again; old invoices stay as they are. (B) The dialog names a balance that is left; it is not paid out by itself.
- Back to `aktif` from `cuti` keeps the teacher only if the quota still allows it; otherwise the teacher is removed and the answer says so.
- Archive (`Arsipkan`) sets `archived_at`; archived students leave lists, counts and billing, but their enrollments, invoices, receipts and cash entries stay. Restore is possible. There is no hard delete.
- Changing the grade re-checks the teacher's levels; a teacher who does not teach the new level is removed, with a notice.

### 4.3 Yearly promotion

`Kenaikan kelas` for one branch (the central admin may run it per branch). The dialog lists the active, non-archived students of the branch who have not yet moved up in the current school year, each with what would happen (`Kelas 3 → 4`, `Kelas 12 → lulus`, teacher dropped), and **nothing is selected at the start: the admin picks the students** (all, none, or by name search). Only the picked students are promoted: each gains one grade; grade 12 becomes `keluar` (graduated) and loses the teacher and sessions; a student whose new level is not taught by the current teacher loses the teacher. Students who are not picked, and students on leave, stay as they are. A branch can run the promotion several times in a school year (for the ones left out), but a student moves at most once per school year (`student_promotions`); a picked student who no longer qualifies (left, archived, on leave, another branch, already moved) is skipped and named in the answer.

Prices do not move with the grade. After the run the dialog offers `Terapkan harga baru` for the students just promoted whose price list now differs (section 6.2), with nothing selected; closing it changes nothing. A student who graduates has the enrollments ended as `selesai`.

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

Students and teachers can be pasted from a spreadsheet (`PasteImport`): map columns, check every cell, save all or nothing. The dialog asks for the program and the start date (today): imported students are enrolled in it without its one-time fees and get no invoice at import (they are existing students); the next run bills them. The import is one audit row with the count.

## 5. Schedule

A session is a weekly slot: branch, teacher, optional student, weekday, start, end. Rules, checked in the write:

- the weekday is one of the lesson days (`bimbel.weekdays`); turning a day off is refused while sessions remain on it ("Masih ada sesi di hari Minggu. Pindahkan atau hapus sesinya dulu.");

- start before end, both within 06:00–22:00;
- the teacher teaches at the branch; the student (if any) belongs to the branch and is active;
- no other session of the same teacher overlaps on the same weekday, in any branch: "Jadwal bentrok: <guru> sudah mengajar <Senin 15.00–16.30> di <Cabang X>.";
- no other session of the same student overlaps on that weekday.

Overlap is `a.start < b.end && b.start < a.end` (touching ends are allowed). The schedule page shows a grid of the lesson days per branch, filterable by teacher; a teacher sees their own week across branches, today first.

## 6. Programs, invoices and payments

Sections marked **(B)** and **(C)** arrive with those phases of [PLAN.md](PLAN.md); the rest of this section is phase A, released in v0.3.0. Up to v0.2.1 the app had a simpler SPP (one tariff table, one bill per month); section 6.18 says how its data moves over. Terms are in `AGENTS.project.md`.

The chain is: a **program** has **fee items**; a student's **enrollment** copies them, with their price; the generator turns them into **invoices** with lines; a **payment** is allocated to those lines and is the receipt.

### 6.1 Programs, fee items and prices

The central admin manages programs at `/app/program`: name, branch (one, or all), active. A program has fee items: name, category (used in the cash book), plan type (section 6.3) with its parameters, required or optional, and a price list. A price row is a grade range, an amount (0 or more) and the month it applies from; the price for a grade and a month is the row whose range contains the grade and whose `valid_from` is the latest one not after the month's first day. This is the old tariff matrix, now per fee item.

- Rows of one fee item with the same `valid_from` may not overlap: "Rentang kelas tumpang tindih dengan harga lain."
- Plan type and parameters are locked once an enrollment uses the item: "Komponen ini sudah dipakai siswa. Buat komponen baru." Prices can always gain a row; a row can be edited or deleted only until an enrollment has copied its amount: "Harga ini sudah dipakai siswa. Tambahkan harga baru dengan bulan berlaku yang lebih baru."
- Program names are unique ("Nama program sudah dipakai."). A new fee item gets its first price at once, for all grades. The price of an instalment item is its total and must be above the DP: "DP harus lebih kecil dari harga total."
- **(C)** A program may offer several session packages, of which a student takes one (section 6.15), so at most one active package can be required: "Program ini sudah punya paket sesi yang wajib. Jadikan salah satunya pilihan." The form starts a new package as optional. A fee per visit counts lessons too, so it shares that place: "Program ini sudah punya biaya per kedatangan yang wajib. …" An enrollment has one of the two: "Pilih satu saja: paket sesi atau biaya per kedatangan."
- A program or fee item is never deleted, only deactivated: no new enrollments, existing ones go on.
- The dashboard warns while an active enrollment has a fee without a price.

### 6.2 Enrollments

`bimbelEnroll(userId, studentId, { programId, startOn, items, discount, payNow })`, by the branch admin, for an `aktif`, non-archived student of an active branch, in a program of that branch or of all branches. In one write it creates the enrollment, one row per chosen fee item (required ones always) with the plan and **the price copied**, and the invoices that are due from the start (section 6.4). The start date is at most 12 months from today, before or after. A second active enrollment in the same program is refused: "Siswa sudah terdaftar di program ini." So is an inactive program: "Program ini tidak menerima pendaftaran baru."

- **The price stays** (decision 10). A new price row, a changed grade or a yearly promotion changes no enrollment by itself.
- **`Terapkan harga baru`** (bulk action, central admin or branch admin for the own branch) lists the enrollments whose copied price differs from the price list for the student's grade in a chosen month, old and new price side by side, nothing selected at the start. The chosen month is where the new price starts: it is stored beside the old one (`next_amount`, `next_from`), periods from that month on take it, and earlier periods keep the old price even when they are issued late. Issued invoices never change. One change is kept at a time: a new one whose month is the same or earlier replaces it; a later one first makes the earlier change the base price, so a period from before both that is billed only then takes the middle price. Instalment plans are not listed: their total was agreed. Each change is audited with the old and new amount. The yearly promotion ends with the same list for the students just promoted (section 4.3).
- A fee without a matching price is copied without one. It is not billed, is reported by name ("harga belum diatur"), and takes the list price at the first run that finds one; after that it stays like any other.
- **Stopping** (`Akhiri`, as `Berhenti` or `Selesai`, or the student becoming `keluar`): the enrollment becomes `berhenti` with an end date. Recurring invoices whose period starts after that date and on which nothing was paid are voided. Instalments are still owed and still issued on their months, unless the admin picks `Hapus sisa cicilan`: then unissued ones are never issued and issued ones with nothing paid are voided. Recurring fees stop. As `Selesai` it does the same, with the status `selesai`: the end is not a dropout. A student who comes back is enrolled again (see below). The end date is at most today. An invoice that was part paid, or that also holds something else, is never voided this way; the answer names it. On an enrollment that already ended, only `Hapus sisa cicilan` is left to do.
- **Coming back.** A new enrollment has its own fees, so what an ended enrollment in the same program was billed for can be billed again: the same month, a required one-time fee, an instalment plan. The enroll form says so before saving, under "Sudah pernah ditagih, akan ditagih lagi", naming each line and its invoice number. It looks at invoices that are not voided and at the chosen fee items: one-time fees and instalments always, recurring periods only when they reach the start month or later. A registration fee from before the upgrade, which is only a cash entry, counts too. It only warns: the admin can save, or first change the start date, give a discount, or void the old unpaid invoice. Session packages are not named: buying one again is ordinary. The student card returns the billed lines (`billed`), so the reach is that of the card.

### 6.3 Plan types and period keys

A line is identified by its enrollment fee and a **period key**. The key comes from the calendar and the plan, never from counting lines that exist.

| Plan type | UI | Parameters | Key | Due date |
|---|---|---|---|---|
| `one_time` | Sekali | none | `once` | the start date |
| `recurring` | Berkala | `interval` in months (1, 3, 6, 12), `periods` (or no end), `dueDay` 1–31 or the start date's day, `prorate` | `YYYY-MM`, the period's first month | `dueDay` in that month |
| `installment` | Cicilan | `dp` (0 or more), `count`, `interval`, `dueDay` | `dp`, `cicil-1` … `cicil-n` | `dp`: the start date; `cicil-k`: `dueDay` in month *start + k × interval* (without a DP: *start + (k − 1) × interval*) |
| `credit` (C) | Paket sesi | `sessions`, `expiresDays` or none, `absentUses` yes/no | `topup-1`, `topup-2` … | `topup-1`: the start date; a refill: the day it is ordered |
| `usage` (C) | Per kedatangan | `absentCounts` yes/no, `dueAfterDays` | `YYYY-MM`, then `YYYY-MM#2` … | issue date + `dueAfterDays` |

- A due day the month does not have becomes the month's last day (31 → 28 February). A due date before the issue date becomes the issue date.
- Proration, only for the first recurring period and only when the item has it: `price × days left including the start date / days in the period`, rounded down to `bimbel.rounding`.
- Instalments: each is `(total − dp) / count` rounded down to `bimbel.rounding`; the last one takes the remainder, so the sum is always the total.
- Month *m* is a recurring period when `(m − start month)` is a multiple of `interval`, and its index, `(m − start month) / interval`, is below `periods`. A voided invoice or a leave therefore never shifts, repeats or prolongs the plan.

### 6.4 Issuing invoices

`bimbelGenerateInvoices(userId, branchId | all, year, month)` issues what month *m* asks for: for each enrollment fee of a non-archived student in an active branch, it works out the month's key (section 6.3) and inserts the line only if no line holds that key. Recurring fees need an `aktif` enrollment and a student not on leave (B: a period whose first day is in no leave, section 6.10); instalments follow section 6.2. Lines of one student with the same due date go in **one invoice**; an issued invoice never gains lines. It returns `{ created, existing, noPrice: [names] }`. Current or past months only.

- **Idempotent**: the unique index on `(enrollment_fee_id, period_key)` refuses a second line, whoever calls and however often.
- Enrolling issues the one-time fees, the DP, and every period from the start month up to the current month (the start month even when it is ahead). What was due before that day is due on it, so it lands on one invoice.
- A one-time fee that had no price is billed by the first run that finds one, whatever the month. A recurring period or instalment without a price is billed by running its own month again.
- **(C)** A run never sells a package. Only the first one, when it had no price at enrollment, is billed by the first run that finds one, like a one-time fee; every other package is ordered with `Isi ulang paket`.
- **(C)** Visits are not asked for by a month of the plan but by what was recorded: section 6.16.
- A period whose price after discount is Rp 0 still gets an invoice, which is `lunas` at once.
- Automatic run (decision 8), unchanged: `autoBilling` on or off, `billingDay` 1–28, the plugin's single `alarm` hook at 00:10 in the business timezone, one audit row, the next run scheduled; saving the setting reschedules; a late alarm in the same month catches up. Everything due in a month is issued on that day, so parents see it before its due date. A whole month missed is issued with `Buat tagihan` for that month.

Invoice number: `INV/<CODE>/<yyyy>/<nnnnnn>`, a counter per branch and year of issue, taken in the same write (decision 14). A branch code is locked once an invoice or a receipt carries it.

### 6.5 Invoice state, voiding, overdue

The state is derived, not stored: voided → `batal`; nothing owed → `lunas`; something paid or credited → `sebagian`; else `belum_bayar`. `owed` is kept in the same write as every change. **Overdue** is `owed > 0` and a due date before today; `Tunggakan` groups it by student with the total and the oldest due date, and a reminder `wa.me` button that names what is left. Archived students are left out, as before.

Voiding (`Batalkan tagihan`, with a reason, central admin or branch admin) is allowed while nothing was paid or credited on the invoice; else "Tagihan ini sudah menerima pembayaran. Batalkan kwitansinya dulu atau buat nota kredit.", or, when a credit note is all that stands, "Tagihan ini punya nota kredit. Batalkan nota kreditnya dulu." The dialog asks `Boleh ditagih ulang?`, **no** by default: the lines keep their keys and the periods are never billed again (as in v0.2.1). With yes, the keys are released and the next `Buat tagihan` for that month bills them once more.

### 6.6 Payment and receipt

`bimbelPay(userId, studentId, { payerName, paidOn, method, invoices: [{ invoiceId, amount }] })` in one write. The sheet lists the student's open invoices, oldest due first, prefilled with what is owed; lowering an amount makes it a part payment (decision 3). For each invoice: it belongs to the student and is open (else "Tagihan ini sudah lunas." or "Tagihan dibatalkan."), and `1 <= amount <= owed` ("Nominal harus antara Rp 1 dan sisa tagihan."). If any fails, nothing is written.

- **One payment is one receipt**, whatever it covers: number `KW/<CODE>/<yyyy>/<mm>/<nnnn>` from the counter `(branch, year and month of paidOn)`, and a random token. In v0.2.1 paying three months made three receipts; now it makes one that lists the three (decision 13).
- The amount on an invoice fills its lines in order (one-time fees first, then a DP), one allocation per line. The cash book gets one `masuk` entry per category among those lines, source `pembayaran`.
- Registration (section 4.1) with `payNow` uses the same function for the one-time lines and the DP; the first month of a recurring fee and the instalments stay open.
- Siblings: a payment belongs to one student. One transfer for two children is recorded as two payments.

### 6.7 Receipt page and WhatsApp

- `/app/spp/kwitansi/:id`: printable receipt (business name, branch, number, student, payer, date, method, recorder, footer), one row per invoice line paid: description, amount, what was left after it, "cicilan ke-n" for a part payment. Amount in figures and words. Print CSS for A5 and 80 mm.
- `/k/:token` (public, `noindex`, `no-store`): the same, read-only, without internal ids. A voided one shows "Kwitansi ini telah dibatalkan." Links issued before the upgrade keep working.
- `Kirim WA` opens `https://wa.me/<parent_phone>?text=…` with the business name, student, what was paid, what is left, number and link, then marks `sent_at`. An open invoice offers a reminder text. No message is sent by the server.

### 6.8 Voiding a payment

The central admin voids a receipt with a reason, in one write: `voided_at` on the payment and its allocations, each amount goes back to its invoice's `owed`, its cash entries are voided (kept, struck through, left out of totals), one audit row. The number is never reused. Phase B adds two refusals, checked in the same write:

- **(B)** money from this payment that went to the balance and is spent: "Kelebihan bayar dari kwitansi ini sudah dipakai. Batalkan pemakaian saldonya dulu." Also a credit note on a line it paid that moved money to the balance (section 6.11).
- **(C)** a session package this payment settled is no longer settled, so its sessions go with it, used or not (decision 27). Lessons it covered take a free session of another package if there is one, else they become a session debt again. The dialog says so before: "Paket sesi dari kwitansi ini sudah dipakai 3 sesi. Setelah dibatalkan, sesi itu menjadi hutang sampai paketnya dibayar." Settling the invoice again grants the sessions again, with a new expiry, and they pay that debt first. Undoing a use of balance and voiding a credit note or an invoice of Rp 0 follow the same rule and warn too.

### 6.9 Discounts (B)

The central admin defines discounts (name, percent or fixed amount) in the tab `Diskon` of the program page ("Nama diskon sudah dipakai."). The list, with how many students use each one, is the central admin's (403 for others); a branch admin sees only the names and values to choose from. Until one is defined, no screen but that tab mentions discounts. Either admin attaches one to an enrollment fee with a first and an optional last month, on the student card or while enrolling; name, kind and value are copied, like the price. For a period the ones valid in its month apply: percents first (added together, at most 100, rounded down to a rupiah), then fixed amounts, never below 0. The line stores the full price and the discount.

- A discount on one fee item never touches another. It applies to recurring fees and to every instalment and the DP that fall in its months (a fixed amount is cut from each of them), and (C) to each session package ordered in its months and to the visits billed for its months (section 6.16), not to one-time fees: those have the one-off registration discount (section 4.1), which exists since v0.1.0 and needs no definition ("Diskon tidak berlaku untuk biaya sekali bayar.", while enrolling "Diskon hanya untuk komponen yang dipilih, bukan biaya sekali bayar."). An enrollment that ended takes none ("Program ini sudah berakhir.").
- The same discount twice on a fee in the same month is refused: "Diskon ini sudah terpasang di bulan yang sama." So is one that was deactivated: "Diskon ini sudah nonaktif."
- `Akhiri` makes the current month its last one; a discount that had not started is removed. Issued invoices never change. The dialog shows the next invoices with the discount before it is saved, from the same functions as the server (`periods.ts`).

### 6.10 Leave (B)

A leave (`Cuti`) belongs to an enrollment: a first day, and a last day set on return. Setting a student to `cuti` opens one on each active enrollment that has none, and `aktif` closes them all; one program can also be paused alone, the student staying `aktif`. **A recurring period whose first day falls in a leave is skipped**, also when a past month is generated later. The first day is the 1st of its month, or the start date in the month the program starts. It does not prolong a plan with a fixed number of periods (decision 18). Instalments go on.

- The first day of a leave of the whole student is at most today; a leave of one program may start later. A first day before the enrollment's start becomes the start. "Hari pertama cuti wajib diisi.", "Hari pertama cuti paling lambat hari ini.", "Program ini sudah cuti." A leave of the whole student takes along one that was planned for later; while it lasts, no program is paused or resumed alone ("Siswa sedang cuti dari semua programnya. Aktifkan lagi siswanya.").
- An invoice issued before the leave was recorded is voided by hand; the dialog names the unpaid ones the leave would cover.
- On return the admin gives the first day back, from the leave's first day ("Tanggal kembali tidak boleh sebelum hari pertama cuti.") to today ("Tanggal kembali paling lambat hari ini."). The day before it is the last day of the leave; back on the first day means there was no leave. In the same write the current month is issued if its first day is no longer in a leave, as when enrolling: back on 1 December bills December at once, back on 2 December starts with January (decision 22). A leave that is still ahead is dropped by `Batalkan cuti`, without a date.
- Ending an enrollment closes its leave.
- In phase A, as in v0.2.1, a student who is `cuti` at the moment of the run gets no recurring line; the phase B migration opens a leave on each active enrollment of such a student. It starts after the last period that was billed, and at the latest on the first day of the current month, so no month since then bills them, also when it is generated later. A month from before the leave that was never billed is asked for when somebody generates it, as for any student; until v0.3.0 a student on leave was skipped for every month.

### 6.11 Balance, credit notes and refunds (B)

For every invoice that is not voided, and for each of its lines, **total = paid + owed + credited**, after every write.

**Balance** (`Saldo`) is a ledger per student, in rupiah; the balance is the sum of its rows and no write may take it below 0 ("Saldo tidak cukup."). Money comes in:

- from what a payment leaves over after its invoices. The pay sheet now asks for the amount received (`Uang diterima`). More than the chosen invoices needs `Simpan kelebihan ke saldo`, else "Ada kelebihan Rp 50.000. Centang "Simpan kelebihan ke saldo" atau ubah nominalnya."; less is refused. A deposit (`Setor`) may have no invoice at all;
- from a credit note on a paid line;
- from the unique code when so set, and from a verified transfer whose invoice needs it no more (section 6.12).

It goes out to invoices with `Pakai saldo`, and by itself on each new invoice at the moment it is issued, oldest due first, while `bimbel.autoApplyBalance` is on. Enrolling with `payNow` records that payment first and uses the balance on what is left, so the receipt is for the amount the form showed. The ledger marks such a use `· otomatis`. Using it writes one ledger row and its allocations per invoice, so each use can be undone alone, but no cash entry: the cash came in with the payment, under category `Saldo siswa`. The central admin undoes a use (`Batalkan pemakaian`), with a reason. The receipt lists money kept as balance as its own row, `Disimpan sebagai saldo siswa`.

**Credit note** (`Nota kredit`): the central admin lowers an issued line, with a reason. It always names an invoice line; `1 <= amount <= line amount − credited before`: "Nominal melebihi nilai tagihan ini." It first lowers what is owed on that line, so an unpaid invoice becomes smaller or `lunas` and leaves the overdue list; only the rest, already paid, goes to the balance. Issued receipts do not change: what a receipt says was left counts the credit notes of its own moment, not later ones. It is voided with a reason, which puts the line back as it was, while its balance part is unspent: "Saldo dari nota kredit ini sudah dipakai. Batalkan pemakaian saldonya dulu."

While a line has a credit note that moved money to the balance, what paid that line cannot be taken back: voiding the receipt, or undoing the use of balance, is refused with "Tagihan ini punya nota kredit yang sudah masuk saldo. Batalkan nota kreditnya dulu." Otherwise the same money would be returned twice.

**Refund** (`Kembalikan saldo`): the central admin pays out part of the balance ("Nominal melebihi saldo siswa."): a negative ledger row and a cash entry `keluar`, category `Pengembalian`, source `pengembalian`. Giving back a paid invoice is a credit note, then a refund. A wrong refund is cancelled by the central admin with a reason: the opposite ledger row, and the cash entry struck through.

### 6.12 Verifying transfers and the unique code (B)

**`bimbel.verifyTransfers`** (decision 11), off by default and off after an upgrade: a transfer is received at once, as in section 6.6. When on, `transfer` payments start as `menunggu`: no receipt number, no allocation, no cash entry, the invoices stay open, and the chosen amounts are kept with the payment. Cash is never verified.

Both admins verify and reject (decision 16), on the page `Transfer` (`/app/transfer`). The menu shows it while verification is on or a transfer waits; Beranda says how many wait.

- `Verifikasi` re-checks the kept amounts in one write: what still fits is allocated, the rest goes to the balance (the page says so before), and only now come the number, token and cash entries. Number and cash entries follow the date of the transfer, not of the check.
- `Tolak` needs a reason and changes nothing else.
- Either on a transfer that no longer waits is refused: "Transfer ini sudah diproses."
- Turning the setting off leaves waiting payments waiting; they can still be verified.
- Paying at registration (section 4.1) by transfer waits like any other. The balance is then not used on the new invoices either: the transfer is meant for them, and what they no longer need when it is verified goes to the balance.
- An invoice with a waiting transfer carries the mark `Transfer menunggu` in every list, and the pay sheet warns, so the money is not recorded twice.

**Unique code.** The code is sent with the bill, before any payment exists, so it lives on a **transfer request**. With verification and `bimbel.uniqueCode` on, `Kirim tagihan` on one or more open invoices of a student creates the request: the sum owed, a code of 1–999, and the exact amount to transfer, shown in the `wa.me` text with `bimbel.transferInfo` (bank and account; required when both are on: "Isi rekening tujuan dulu."). `Kirim tagihan` then takes the place of `Ingatkan`. With codes off, `Ingatkan` stays; its text names the account while verification is on and one is filled in. With verification off nothing changes, and a request is refused: "Kode unik sedang dimatikan."

- The exact amount is unique among open requests of **all branches** (branches may share a bank account); the code starts at a random number and walks up. When all 999 are taken the request has no code and says so: "Kode unik habis. Cocokkan transfer ini secara manual." Sending that bill again tries once more.
- Sending the same invoices again, with the same sums, reuses the open request and its code. Any change to what is owed on them, or a new request for one of them, cancels it.
- A request lapses after 30 days (decision 21), unless a transfer for it waits. There is no job for it: whoever looks for a code or an amount first closes the lapsed ones in the way, in the same write. A list shows a lapsed one as `Kedaluwarsa` either way.
- `Cari transfer` takes the amount from the bank statement and finds the one open request in the admin's reach; another branch's is not found. It fills in the student, invoices and amount. `Catat dan verifikasi` receives it in one step, because the statement is in view; `Catat dulu` leaves it waiting. The request stays reserved while the payment waits ("Permintaan ini sudah diproses."), is used up on verification and reopens on rejection. While a transfer waits its amount is given to nobody else and the search says it was recorded, even when its request was cancelled meanwhile because the bill was paid another way. An unknown amount is recorded by hand. `Tagihan terkirim` lists the newest 100 requests.
- The code's rupiah are income (`Pendapatan lain`) or go to the balance: `bimbel.uniqueCodePolicy`. The receipt lists them as `Kode unik transfer`.

### 6.13 Late fee (B)

Built, and off by default (decision 17): `bimbel.lateFee` (0 = off) and `bimbel.graceDays` (7). When on, the single alarm wakes daily (its next time is the earlier of the billing run and the next 00:10) and issues, for each invoice still owed more than `graceDays` after its due date, **one separate invoice** with the fee, linked by `late_of`: one line `Denda keterlambatan <invoice number>`, category `Denda`, due on the day it is issued. Due 30 November with 7 days of grace: the fee comes on 8 December.

- `late_of` is unique, so an invoice gets one late fee ever, however many days pass. Voiding it is how a fee is waived (`Hapus denda`, both admins (decision 19), with a reason, no question about billing again), and it does not come back.
- Late fee invoices get no late fee themselves. Nor do invoices of archived students.
- Only invoices due on or after the day the fee was turned on (`bimbel.lateFeeSince`) count, so turning it on never fines old arrears; off and on again starts from the new day.
- **No late fee while a transfer for that invoice waits** (decision 20): the parent has paid and the office has not looked yet. If it is rejected, the next night issues the fee.
- Voiding an invoice voids its unpaid late fee (reason `Tagihan asalnya dibatalkan`).
- A late fee is an invoice like any other: with `Pakai saldo otomatis` the student's balance pays it when it is issued. Each invoice of the pair names the other, with a link.
- The options are in `Transfer & denda`: `Besar denda` (at least Rp 1, "Besar denda minimal Rp 1.") and `Masa tenggang` ("Masa tenggang 0 sampai 60 hari."). Changing the amount or the grace while it is on keeps the start date. A night that issues fees leaves one audit row `Denda terbit` with their number.
- **One alarm for two jobs.** The time of the next billing run is kept beside the alarm in the object's storage (`bimbel:billingAt`), because the late fee wakes the alarm every night. The alarm bills only when that time has passed, issues late fees while they are on, and then sets the earlier of the two next times; so saving one never moves the other. Like the alarm itself this time is not in a backup and is worked out again after a restore. A database from before it (v0.3.0) has an alarm and no such time: that alarm counts as the billing run. A night missed is caught up by the next one, and each fee is issued once.

Nothing is ever blocked for a late payer (decision 17): the design's `block_after_days` is dropped.

### 6.14 Student attendance (C)

New: today only teachers have attendance (section 8). Who was at a lesson is recorded per enrollment, date and start time: `hadir`, `izin` or `alpa`, with a note (at most 200 characters). This never touches the teachers' QR attendance.

**The page `Kehadiran siswa`** lists one day's lessons from the weekly schedule, by start time. One tap on `Hadir`, `Izin` or `Alpa` saves; another tap changes it. The note, and `Hapus`, are behind an icon in the row. Above the list are today and the 7 days before, each marked while a scheduled student is not recorded; an admin can also pick any older date. Each row shows the sessions left with their expiry, or the sessions owed (section 6.15), or that the program is paid per visit.

- **Who** (decision 24): a teacher for the own students, today and up to 7 days back ("Guru hanya bisa mencatat sampai 7 hari ke belakang. Minta Admin Cabang."); a branch admin for the whole branch and the central admin for all, any past day. Own students are those assigned to the teacher and those in the teacher's own sessions in the schedule. Within the same reach they correct or delete a record, whoever made it; a change or deletion by an admin is audited. Another student answers 404.
- **A teacher never sees an amount in rupiah**, here or anywhere: not a price, a balance or an invoice. The number of sessions left or owed is not an amount.
- **Which program**: the schedule names a student, not a program. With several active programs the row starts with the one last recorded for that student at that hour (in the last 60 days), else the one that counts sessions or visits, else the oldest; it can be changed in the row, and the record moves with it.
- `Sesi tambahan` records a lesson outside the schedule: student, program, date, start time. A group session names no student in the schedule, so its row only has `Tambah siswa`, which opens the same form with its hour.
- A new record is under the teacher who records it; for an admin under the one in the schedule, else the one picked with a group session, else the student's own.
- The answer to a write holds the student's rows of that day, and the page puts them in place: it does not load the day again.
- The schedule keeps no history: an older day lists the slots of today's schedule, plus everything recorded on that day.
- A tap that is sent twice, or by two people at once, saves one record: it says what the attendance is, not what to add. Refused is a second lesson typed in for the same hour, and one in another program of the same student at that hour ("Kehadiran sesi ini sudah dicatat."); a future date ("Kehadiran tidak bisa dicatat untuk tanggal yang akan datang."); a day before the enrollment started or after it ended ("Siswa tidak ikut program ini di tanggal itu."); a day in a leave ("Siswa sedang cuti di tanggal ini."); billed attendance (section 6.16; a teacher reads "Kehadiran ini sudah ditagih. Hubungi Admin Cabang.", without the invoice).

### 6.15 Session packages (C)

Each `credit` line, once nothing is owed on it, grants one **lot**: its number of sessions, and an expiry `expiresDays` after the grant (or none). Remaining sessions are counted per lot; a sum over all lots would keep expired sessions alive. Any write that leaves the line unpaid again (voiding a payment, undoing a use of balance, voiding a credit note) takes the lot away (section 6.8), and settling it again grants a new one with an expiry counted from that day. An enrollment has at most one package fee: "Pilih satu paket sesi saja."; a refill repeats it (decision 26).

- `hadir` uses one session, `alpa` too when the package says so, `izin` never. It comes from the lot that expires first among those whose expiry is not before **the lesson's date**; a lot also covers lessons from before it was granted. After every change to a lesson, a lot or a credit note, one function (`packages.ts`) works out anew which lesson uses which lot, and stores the outcome (`lot_id`, `owed`, `free`): the lessons in the order of date and hour, each from the lot that expires first, is still valid on the lesson's date and has a free session. The result depends only on what is recorded, not on the order in which it was entered, and a lesson is owed only when no session can cover it.
- An expired lot counts for nothing afterwards; no job is needed, and uses made before the expiry stay.
- `Isi ulang paket` issues the next `topup-n` (n follows the highest key ever used, voided ones included), at the copied price less the fee's discount; refused while one is unpaid: "Masih ada paket yang belum dibayar." The pay sheet opens right after; while a package is unpaid the button reads `Bayar paket` and opens its pay sheet at once. The order names the package the dialog showed, so a second tap, or a colleague's at the same moment, orders nothing: "Paket ini sudah dipesan. Muat ulang halaman." Also refused: "Harga paket belum diatur." and an enrollment that ended, "Program ini sudah berakhir." Both admins may order; a teacher may not and does not see that a package is unpaid. Before ordering the dialog says how many owed sessions the package will pay and what is then left or still owed.
- Ending a leave moves the expiry of the enrollment's unexpired lots (as of the leave's first day) by the leave's length. A lot granted during the leave moves by the days from its grant on; one granted after it does not move. While the leave is open, a lot that passes its date is still shown as left, because the return will move it.
- A package that is ordered and unpaid stays when the enrollment ends, and is voided by hand.
- A credit note on a package line also says how many unused sessions it cancels, at most what remains: "Paling banyak 2 sesi yang belum dipakai."; without a number, "Isi jumlah sesi yang dibatalkan, 0 bila tidak ada." The dialog starts with all unused sessions and their value. A note that takes all that is left of the line cancels all unused sessions, whatever was typed: so a package nobody paid grants none, and its lessons stay owed. Sessions already used keep their package. Voiding the note brings its sessions back.

**Session debt** (`Hutang sesi`, decision 23). A lesson that takes a session when none is left is always saved; the student then owes that session. There is no limit.

- The staff member reads "Paket sesi habis. Tawarkan isi ulang.", a teacher that it is recorded as a session debt. The number stands as `Hutang 2 sesi` in the attendance list, on `Kartu siswa` and in the report `Sisa sesi`; on the card each lesson says which package covers it or `Hutang`.
- **The next package pays the debt first, the oldest lesson first**, at the moment it is settled. So does every session that comes free later (an attendance undone or changed to `izin`, an expiry moved by a leave). A package that is ordered but not paid pays nothing yet.
- **A debt larger than the next package** takes all its sessions; what remains stays a debt, the most recent lessons, and the package after it goes on. With 5 owed and a package of 4: 1 owed, none left.
- A debt belongs to its enrollment: it never moves to another program, nor to a new enrollment of the same student. It never expires, and a leave does not change it.
- **When the enrollment ends** (decision 25). Ending never fails because of a debt. `Akhiri` shows it and asks for one of three: `Tagih` (chosen at the start), an invoice line `Hutang 2 sesi, Paket 8 sesi` at the package price divided by its sessions, rounded down to `bimbel.rounding`, due today; `Hapus hutangnya`, with a reason, audited; or `Putuskan nanti`. Billing and dropping are both a `topup-n` line whose lot holds exactly the owed sessions, the dropped one with a discount of its whole price, so an invoice of Rp 0 covers the lessons at once and stays visible on the card. Both admins may do this. The price is that of the package before the fee's discount. While a package is unpaid neither is possible: it pays the debt when it is paid, or is voided first ("Masih ada paket yang belum dibayar."). The choice names the number of sessions it showed, so one that is sent twice counts once: "Jumlah hutang sesi sudah berubah. Muat ulang halaman." Ending also closes an open leave; what that pays is not billed. Also refused: "Tidak ada hutang sesi.", "Harga paket belum diatur." (`Tagih` only), "Alasan wajib diisi." (`Hapus`), and outside `Akhiri` a program that still runs, "Program ini masih berjalan. Hutangnya dilunasi paket berikutnya."
- **When a student leaves** (`keluar`) or graduates in the yearly promotion, nobody is asked: the enrollments end and the debt stays, as with `Putuskan nanti`. The answer names it ("Masih hutang 2 sesi; selesaikan di Kartu siswa."), the promotion names each such student, and `Selesaikan hutang` on the card offers the same choice. Until then it stays in the report, also for students who left; not for archived ones.
- Sessions still left when an enrollment ends cannot be used any more. Giving their money back is a credit note.

### 6.16 Visits (C)

`usage` fees are billed after the month ends: the run in month *m + 1* (or `Buat tagihan` for a closed month *m*) takes **every billable attendance not billed yet, dated up to the end of month *m***, writes one line (quantity × price) and marks each attendance with that line, in one write.

- Which visits are open is read from the lessons themselves (`billed_line_id`), never from the calendar, so nothing depends on when a lesson was entered or how often a run is repeated. While a month is running, a run for it closes the month before; a run for a past month closes that month.
- Attendance entered after its month was billed is therefore billed by the next run. If the same month is run again, the line gets the key `YYYY-MM#2`, then `#3`. The line's description counts visits per month, newest first ("8 kunjungan November, 1 kunjungan Oktober"); beyond two months the rest is one number ("2 kunjungan sebelum Oktober"). Nothing new, no line.
- `hadir` is a visit, `alpa` only with `absentCounts`, `izin` never. The line is due `dueAfterDays` (0–60: "Jatuh tempo harus 0 sampai 60 hari setelah terbit.") after its issue.
- Discounts are those of the closed month, also for older visits on the line: percents on every line, a fixed amount only on the first line of that month, not on `#2`. Without a price the student is named in `noPrice` and the visits stay open.
- Billed attendance is locked: "Kehadiran ini sudah ditagih di INV/PST/2026/000123. Buat nota kredit untuk mengoreksinya." A teacher reads "Kehadiran ini sudah ditagih. Hubungi Admin Cabang.", without the number. Voiding the invoice with `Boleh ditagih ulang` unmarks them; without it they stay marked and are never billed again.
- Visits before the enrollment stopped are still billed after it stops, also when the student left; those of an archived student wait until it is taken out of the archive. Coming back from a leave (section 6.10) bills no visits: the run does.

### 6.17 Reports

- Phase A: `Tunggakan`; `Kartu siswa` (`/app/siswa/:id`, opened from the student's name: enrollments, invoices and payments, newest first; also where a student is enrolled in another program, a program is ended, and the open invoices are paid); invoiced and paid per program and category for a month.
- The tab `Laporan` of `Tagihan` holds `Per program`, `Umur piutang` and `Saldo siswa`; the choice is in the address (`?tab=laporan&laporan=umur`).
- Phase B: `Umur piutang` (what is overdue, per student, by days late: 1–30, 31–60, 61–90, over 90, the highest total first; worked out from the rows of `Tunggakan`, so the two totals cannot differ, and archived students are left out of both), `Menunggu verifikasi` (number and sum, above the list on the page `Transfer`), `Saldo siswa` (what the business owes students, those who left or are archived included, with the day of the last change). The report per program shows invoiced, credited (the column appears once there is a credit note in the month), paid (from the balance too) and left; so does Beranda, where a month asks for its total less what was credited. The student card gains the balance, its ledger (`Buku saldo`), leave and discounts.
- Phase C: `Sisa sesi` in `Laporan`: per enrollment with a package the sessions owed, the sessions left and the next expiry; the largest debt first, then what expires soonest. An ended enrollment is listed while it owes, an archived student is not. Its button is `Isi ulang paket`, `Bayar paket`, or `Selesaikan hutang` for an ended one. `Kartu siswa` gains each package with its own expiry and what was used, cancelled and lost (`hangus`), the visits not billed yet, and the list `Kehadiran`: every lesson, newest first, with what pays for it (the package, `Hutang`, `Belum ditagih`, or a link to the invoice).

Branch admins see their branch; the central admin all. Each total equals the sum of the rows it lists.

### 6.18 Upgrade from v0.2.1

v0.2.1 is in the public installer catalog, so its data moves by itself, at the first start of the new version, in migration `bimbel_0004_programs` (migrations 0001–0003 are not touched). SQL only, one transaction: it moves everything or the old data stays as it was.

| Old | New | Rule |
|---|---|---|
| (none) | `programs`, `fee_items` | One program `Reguler` for all branches with `SPP` (recurring, every month, no end, due day 31, no proration) and `Pendaftaran` (one-time). |
| `tariffs` | `fee_prices` of `SPP` | Row by row: grades, amount, `valid_from`. |
| setting `bimbel.registrationFee` | `fee_prices` of `Pendaftaran`, grades 0–12 | The saved value, or 100000 when none was saved. The setting is then gone from the form. |
| `students` | `enrollments`, `enrollment_fees` | One enrollment each in `Reguler` from `registered_on`, `berhenti` for `keluar`, else `aktif`; only the `SPP` fee, so no old student is billed a registration. Its price is what v0.2.1 would have used for the next bill: the tariff for the student's grade in the month after the last bill, or the current month if that is later. No tariff, no price. The end date of a `berhenti` one stays empty: v0.2.1 did not keep it. |
| `bills` | `invoices`, `invoice_lines` | Same id; one line, key `YYYY-MM`; amount and paid kept; due on the month's last day, which keeps the overdue list the same; issued on the day the bill was made, number from the new counter in id order. `batal` → voided with its reason (dated like the bill: v0.2.1 kept the time only in the audit log), the key still held, so it is not billed again. |
| `receipts` | `payments`, `allocations` | Same id, **number and token**, payer, date, method, recorder, `sent_at`, void data; one allocation each. |
| `receipt_counters`, `billing_runs` | unchanged | Numbering goes on; a month already run is not run again by the alarm. |
| `cash` | `cash` (rebuilt: SQLite cannot change its `source` check) | Same rows and ids; source `spp` → `pembayaran`, whose `source_id` is the payment with the same id. Old `pendaftaran` entries stay as they are: no invoice is invented for them. |

Days are in the business time zone. SQLite knows no zone names, so the migration maps Makassar, Singapore and Kuala Lumpur to UTC+8, Jayapura to UTC+9 and everything else to UTC+7; without this a bill made by the alarm at 00:10 would be dated, and numbered, in the month or year before. A fresh installation runs the same SQL and starts with the program `Reguler`, without a monthly price.

`tariffs`, `bills` and `receipts` stayed, unread, through v0.3.0. The first migration of phase B, `bimbel_0005_balance`, drops them and changes no amount: `migrations.test.ts` compares every row of v0.3.0, and what each student was invoiced, paid and owes, before and after.

What changes for the user: a tariff for a later month no longer reaches existing students by itself (decision 10); the release notes and the `Terapkan harga baru` list say so. Months before a student's start date can no longer be billed. The app cannot go back to v0.2.1 afterwards (an older Worker refuses a database with unknown migrations), so the release notes ask for a backup first.

Proof: **TC-17** and **TC-18** build a v0.2.1 database (migrations 0001–0003 and rows of every kind), migrate it and compare. A throwaway draft of this SQL was run in workerd on 2026-12-23 with made-up data (1,900 bills, 1,900 receipts): paid amounts, the overdue total, cash totals per branch, month and category, and receipt numbers and tokens were equal, with no broken foreign key. The real migration and its test (`migrations.test.ts`) prove the same on every run of the tests; the parts of TC-17 and TC-18 that need the new code (generating, the public link, voiding, restore) come with that code.

### 6.19 Rows per day on the Free Plan

Limits: 5,000,000 rows read and 100,000 written per day. Rows written include indexes. The upgrade was measured with the migration itself on 400 students and 4,800 bills, the late fee and the unique code by `rows.test.ts` on 1,000 students with 12,000 paid and 1,000 open invoices, 300 of them late, and the rest by the same file (TC-28) on 100 students with a year of invoices.

| Work | Read | Written |
|---|---|---|
| Issue one invoice with one line, in a run | about 26 | 11 |
| One payment on one invoice | about 46 | 16 |
| A month's run again, 400 students, nothing to do | about 3,200 (8 per student) | 0 |
| Overdue list, 1,200 overdue invoices | about 9,600 (8 per invoice, with its student, branch and lines) | 0 |
| A night that issues 300 late fees | 6,905 (about 23 per fee) | 3,601 (12 per fee) |
| A night with 300 invoices still late and nothing to issue | 605 (2 per late invoice) | 0 |
| Sending a bill with a unique code | 47; 2,042 when 998 other open requests ask for the same sum | 10 |
| Finding a transfer by its amount | 14 | 0 |
| The report `Saldo siswa`, 1,000 students with 3 ledger rows each | 6,002 (the whole ledger once) | 0 |
| A day of `Kehadiran siswa`, a branch with 1,000 students and 200 lessons that day, a year of attendance | 1,802 before anybody is recorded, 3,003 after | 0 |
| The eight days above it, once per visit | 3,023 | 0 |
| The same two for a teacher with 25 students and 5 lessons | 224 and 100 | 0 |
| One tap | 51 | 5 |
| (C) The same day when each of the 1,000 students has had seven session packages, six used up | 5,000 | 0 |
| (C) One tap for such a student with 50 lessons: every lesson and lot of the enrollment is worked out anew | 153 | 9 |
| (C) The dialog `Isi ulang paket` for the same student | 53 | 0 |
| (C) The run that bills 1,000 students for last month's visits, 4 each, with a year of attendance | 63,000 (63 per student) | 19,001 |
| (C) The same run again, nothing to do | 9,001 | 0 |
| (C) The report `Sisa sesi`, 1,000 enrollments with a package and 24 paid invoices per student | 40,298 | 0 |
| (C) `Kartu siswa` with 104 lessons and 24 invoices | 976 | 0 |
| The upgrade | about 39 per old bill | about 18 per old bill with one receipt |

- 1,000 students: the billing day writes about 11,000 rows, and all of them paying on one day about 16,000 more. The run is a small part of the daily limit.
- Lists of open invoices read a partial index on `owed > 0`, so years of paid invoices cost nothing. Balance, lots and unbilled attendance are read per student or enrollment through their indexes, never by a scan of the table; only the report `Saldo siswa` reads the whole ledger, and `Sisa sesi` the invoices of every student with a package, when somebody opens them.
- The upgrade fits a day up to roughly 5,000 old bills. The first release was on 2026-11-25, so no install should be near that; the release notes say that a larger one needs the Workers Paid plan on that day.
- Picking a code reads the codes given out for the same sum, twice at most, so sending 999 bills of one same sum reads about a million rows in total: a fifth of a day, and only then. Finding a transfer reads one index entry however many bills were sent.
- Nothing here polls, and the only public page is the receipt, read by its unique token.

## 7. Cash book

- Manual entries: date, type, category (free text, suggestions from categories used in the branch), amount > 0 (the form refuses 0 and negatives), note. Editable and voidable by the branch admin within the same month, by the central admin at any time; each change is audited.
- Automatic entries (`pembayaran`, `pengembalian`, and `pendaftaran` from before phase A) cannot be edited; they change only through their source (voiding the receipt). A payment makes one entry per fee category (section 6.6).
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

## 9. Decisions

By the user on 2026-11-24:

1. **Sign-in**: username for everyone (teachers get their employee number by default). No email login.
2. **Parent phone visible to teachers**: no.
3. **Partial payments (cicilan)**: yes, any amount up to what is left, one receipt per payment (section 6.6).
4. **Lesson days**: a setting (`bimbel.weekdays`), default Monday to Saturday (section 5).
5. **Kiosk device**: no login. The screen opens `/kiosk`, shows a pairing code, and a branch admin enters it (section 8.4). Changed on 2026-11-24 from "logged in as the branch admin", after the user preferred a screen that needs no password and can be revoked on its own.
6. **Geofence or selfie on scan**: no; the 30-second QR is the proof of presence.
7. **Data**: a fresh start with demo data from `bun run seed`; no import from a running database of the reference app.
8. **Automatic bills**: on or off, on a chosen day of the month (1–28), both set by the central admin (section 6.4).

By the user on 2026-12-23:

9. **New payment model, in three phases**: A, programs, fee items and enrollments with one-time, recurring and instalment plans, invoices with several lines, SPP moved over; B, discounts, leave, money balance, transfer verification with a unique code; C, student attendance, then session packages and per-visit fees. Changes the single tariff table and one bill per month of the first version.
10. **The price is copied at enrollment and stays.** At the yearly promotion the admin is offered the new price for the promoted students; nothing changes by itself (sections 4.3, 6.2). Changed from "each bill takes the tariff of its month".
11. **Verifying transfers is a setting.** Off, staff record a transfer as received at once, as before (section 6.12).
12. **The registration fee is paid at once** by default, with a receipt; the admin can turn that off per registration (section 4.1). Extended on 2026-12-23 (user): the DP of an instalment plan is paid in the same payment, on the same receipt.
13. **One payment is one receipt**, also when it covers several months (section 6.6). Changed from one receipt per month paid.
14. **Invoice numbers run per branch per year** (section 6.4).
15. **Moving a student to another branch** comes later, as its own small phase.

By the user on 2026-12-24, for phase B:

16. **Who does what with money**: both admins verify or reject transfers; credit notes, refunds and voiding a receipt only the central admin (sections 2, 6.11, 6.12).
17. **Late fee**: built, off by default. Access is never blocked for late payers; `block_after_days` of the design is dropped (section 6.13).
18. **A leave does not prolong** a program with a fixed number of periods; it keeps its end month (section 6.10).

By the user on 2026-12-24, with the prototype of phase B:

19. **Waiving a late fee**: both admins, like voiding any invoice nothing was paid on (section 6.13).
20. **No late fee while a transfer waits** to be verified (section 6.13).
21. **A transfer request lapses after 30 days** (section 6.12).
22. **Back from leave on or before the 1st** issues that month at once (section 6.10).

By the user on 2026-12-24, for phase C:

23. **A lesson without a session left is always saved, as a kind of debt** ("semacam hutang"): the student owes sessions, the number is shown, and the next package pays the debt first, the oldest lesson first (section 6.15).
24. **Who records student attendance**: the teacher for the own students, up to 7 days back, and the branch admin for the whole branch. A teacher never sees an amount in rupiah (section 6.14).

By the user on 2026-12-24, with the prototype of phase C (questions 16–19 of section 11, all as recommended):

25. **A session debt when a program ends**: the admin chooses: bill it per session (package price divided by its sessions, the default), drop it with a reason, or decide later. For a student who leaves or graduates the debt stays until someone settles it on the card (section 6.15).
26. **A refill repeats the package chosen at enrollment**; no other size for now (section 6.15).
27. **The receipt of a package already used may be voided**: its used sessions become a debt again until the package is paid (section 6.8). Changed on 2026-12-24 from: refused.
28. **The first package is paid at registration**, on the same receipt as the one-time fees and the DP; the box can be unticked (section 4.1).

Recommended, followed unless the user objects (told on 2026-12-24, no objection): questions 10 and 11 of section 11.

## 10. Acceptance

The reference's test cases, adapted, are acceptance tests (Vitest in workerd, through `call()` and RPC):

| Id | Check |
|---|---|
| TC-01/02 | Correct and wrong password (starter). |
| TC-03 | A branch admin changing programs, prices or settings gets 403. |
| TC-04/05 | A student is saved in the admin's branch; missing required fields return 400 with field errors and save nothing. |
| TC-06/07 | Assigning to a full teacher or a teacher without the level is refused. |
| TC-08 | An overlapping session of the same teacher, in another branch, is refused. |
| TC-09 | Generating twice for a month creates no duplicate. |
| TC-10/11 | Paying sets `lunas` with a unique receipt number and a cash entry; paying again is refused. Paying less sets `sebagian`; further payments up to the amount make it `lunas`; an amount above what is left (in phase B: without `Simpan kelebihan ke saldo`), or 0, is refused and writes nothing. |
| TC-12 | A cash entry of 0 or a negative amount is refused. |
| TC-13 | Report totals equal the sum of the period's entries. |
| TC-14 | An expired token (window `w − 2`) is refused. |
| TC-15 | A teacher calling any program, invoice, payment or cash route gets 403; a teacher's session never lists another branch. |
| TC-16 | Kiosk pairing: a screen with no cookie gets `new`, then `pending` with a code; after the admin enters the code the next state is `paired` and its token is accepted by `bimbelScan` for that branch only. A wrong, expired or already used code is refused and pairs nothing; a branch admin cannot pair for, list or revoke another branch's device (403 or 404); a teacher or unlinked `member` cannot pair; a revoked device gets `new` and its old cookie never works again; the 101st pending request is refused; no answer contains `qr_secret`. |
| **Phase A** | |
| TC-17 | **Upgrade, amounts.** A v0.2.1 database (migrations 0001–0003) with students `aktif`, `cuti`, `keluar`, archived and without a tariff; bills unpaid, part paid, paid, cancelled; receipts, some voided; a tariff for next month; registration entries with and without a saved fee setting. After the migration: `foreign_key_check` is empty, each bill's amount, paid and state, the overdue list per student, and the cash report per branch, month and category equal the old ones; generating every old month creates nothing, a cancelled one included; the next month bills what v0.2.1 would have. |
| TC-18 | **Upgrade, receipts.** `/k/:token` of each old receipt shows the same number, student, amount and voided state; the next receipt of a month continues its counter; voiding an old receipt gives the amount back to its invoice and voids its old cash entry. A backup of the migrated database restores equal. |
| TC-19 | Enrolling copies plan and price and issues the invoices due: fees with the same due date in one invoice with several lines, others apart. `payNow` gives one receipt covering the one-time fees and the DP, with a cash entry per category, and leaves a monthly fee due the same day open. A second active enrollment in the program is refused. A failing item saves nothing, the student included. |
| TC-20 | A new price, a new grade and a promotion change no enrollment. `Terapkan harga baru` changes only the picked ones, only from the chosen month on (an earlier month issued late keeps the old price), leaves issued invoices alone, and writes old and new amount to the audit log. A fee without a price is reported, then billed once a price exists. |
| TC-21 | Recurring: intervals of 1 and 6 months hit the right months; `periods` ends the plan; due day 31 gives 28 or 29 February; the first period is prorated and rounded down only when the item says so. |
| TC-22 | **Keys, not counts.** With `periods: 6`, voiding the invoice of month 2 leaves months 3–6 as they were, adds no seventh, and month 2 is not billed again; voided with `Boleh ditagih ulang` it is billed again exactly once. |
| TC-23 | Instalments: DP plus instalments equal the total, the remainder on the last. After stopping they go on; with `Hapus sisa cicilan` none is issued and unpaid ones are voided. Unpaid recurring invoices for later periods are voided, part-paid ones stay. |
| TC-24 | One payment over two invoices with three categories: one receipt number, allocations that add up, one cash entry per category. If one invoice fails, nothing is written and the counter does not move. |
| TC-25 | Voiding that receipt restores both invoices and voids all its cash entries; the number is not reused; a branch admin gets 403. |
| TC-26 | An invoice with a payment cannot be voided; one of Rp 0 is `lunas` at once and never overdue; an invoice is overdue the day after its due date, not on it. |
| TC-27 | Another branch's enrollment, invoice or payment answers 404; a program of another branch cannot be chosen; a branch admin changing a program gets 403. |
| TC-28 | Rows: for 100 students, a first run, a repeated run and a payment stay within twice the numbers of section 6.19; the overdue query uses the partial index (`EXPLAIN QUERY PLAN`). |
| **Phase B** | |
| TC-29 | Discounts: percent before fixed, never below 0, only within their months and only on their fee item; 100% gives a `lunas` invoice of Rp 0; changing a discount later changes no enrollment, ending one no issued invoice; the same one twice in a month is refused; a branch admin attaches one but gets 403 on the list of discounts. |
| TC-30 | **Leave.** A period whose first day is in a leave is skipped, also when generated afterwards; the next ones keep their keys, and `periods` is not prolonged; instalments go on. Pausing one program leaves the other billed. Back on the 1st issues the current month at once, back on the 2nd does not; a return before the leave or after today is refused. The migration opens a leave for each `cuti` student. |
| TC-31 | **Credit note.** On an unpaid invoice for its full amount: nothing owed, gone from the overdue list, no balance. On a part-paid one: first what is owed, the rest to the balance. More than the line, or without a line, is refused. Old receipts read the same. Voiding it puts the line back, and is refused once its balance is spent; voiding the receipt under it is refused first. After each step total = paid + owed + credited. A branch admin gets 403. |
| TC-32 | Balance: an overpayment and a deposit land in it; a new invoice uses it, with no second cash entry; it never goes below 0; voiding a payment whose excess is spent is refused and writes nothing; a refund lowers it and writes a `keluar` entry, and cancelling it reverses both; money above the invoices without `Simpan kelebihan ke saldo` is refused; undoing a use, a refund or its cancelling by a branch admin gets 403; the sum of the ledger equals the report. |
| TC-33 | Verification off: a transfer is received at once. On: it waits with no number, allocation or cash entry; verifying does all in one write, and what an invoice no longer needs goes to the balance; verifying twice is refused; rejecting leaves the invoices open; a branch admin does both for the own branch, and another branch's transfer answers 404; turned off, a waiting one can still be verified. |
| TC-34 | **Unique code.** Sending a bill stores the code before any payment exists; the amount from the statement finds that request; sending again keeps the code; two open requests never share an amount, across branches too; with all 999 taken the request is made without a code; a lapsed, cancelled or used code can be given out again; a branch admin does not find another branch's amount; a request with a waiting transfer does not lapse, and reopens on rejection; the code's rupiah land where `uniqueCodePolicy` says. |
| TC-35 | **Late fee.** Running the job on 10 days in a row gives one late fee per invoice; a voided one does not return; none within the grace days, on a late fee invoice, for invoices due before it was turned on, or while a transfer for the invoice waits; voiding an invoice voids its unpaid late fee; the database itself refuses a second late fee for the same invoice. |
| TC-36 | Ageing, waiting transfers and balances add up to their rows and stay within the branch; ageing equals the overdue total; balances of students who left are counted; invoiced = credited + paid + left per program. |
| **Phase C** | |
| TC-37 | A teacher records attendance only for own students (assigned, or in the own schedule), today and up to 7 days back, not 8; gets 404 for others, and no answer to a teacher holds an amount; the branch admin records any past day of the own branch; a future day, a day in a leave or outside the enrollment and the same lesson twice are refused; the teachers' QR attendance is unchanged. |
| TC-38 | **Sessions expire per lot.** With 2 left in a lot that expired and 8 in a new one, 8 remain, not 10; use goes to the lot that expires first; attendance dated before the expiry but entered later uses the old lot; a leave moves the expiry; undoing gives the session back; without sessions the attendance is saved as a debt (TC-43). Lessons entered in any order give the same result. |
| TC-39 | **Voiding a paid package, and credit notes on one.** Unused: the payment is voided and the lot is gone, and paying again grants it once. Three sessions used: also voided; the three become a debt, the attendance stays, a refill is refused while the package is unpaid, and paying again covers them and leaves the rest. With free sessions in another package those cover them instead. The same for undoing a use of balance and for voiding a credit note that settled the package. A part payment grants nothing, nor does a credit note for all of an unpaid package. A note cancels at most the unused sessions; voiding it brings them back. |
| TC-40 | **Late attendance.** A visit in month 1 entered after month 1 was billed is billed by month 2's run, or as `#2` when month 1 is run again, exactly once; a third run creates nothing. Visits before a stop are billed. |
| TC-41 | Billed attendance cannot be changed or deleted; after voiding its invoice with `Boleh ditagih ulang` it can, and is billed again once. |
| TC-42 | **Coming back.** After an enrollment ended, the form of a new one in the same program names the month, the one-time fees and the instalment plan that would be billed twice. A month before the new start, a voided invoice, another program and an item that is not chosen are not named. Saving still works. A student from v0.2.1 who had left is covered. |
| TC-43 | **Session debt.** With no session left a lesson is saved and owed; the list, the card and the report show the same number. A paid package covers the oldest first: 2 owed and a package of 8 leaves 6; 5 owed and a package of 4 leaves 1 owed, the newest lesson. An unpaid package covers nothing. Undoing a covered lesson pays the oldest debt. Ending the enrollment offers to bill the debt, drop it with a reason, or decide later (decision 25); both ways cover exactly the owed lessons, once, not while a package is unpaid, and not for a teacher or an admin of another branch. Leaving and graduating keep the debt and name it; a debt never moves to another enrollment. |

Plus: the alarm generates on the configured day and not when automatic billing is off, and saving the setting reschedules it; a session on a day that is not a lesson day is refused, and so is turning off a day that still has sessions; branch isolation for every list and detail (another branch's id answers 404), the quota under a batch assignment, a student moves up at most once per school year and only when picked, a voided receipt (full or part) recomputes the invoice's paid amount and state and leaves cash totals right, receipt numbers stay unique and gapless per branch and month, the public receipt shows no internal ids, and every write method is wrapped in `write(...)` (starter test).

## 11. Open questions

Nothing waits for an answer now. Questions 1–4 were answered on 2026-12-23 (decisions 12–15), 5–9 and 12–19 on 2026-12-24 (decisions 16–28); the others keep their numbers.

Recommended, followed unless the user objects (the user was told on 2026-12-24 and did not object):

10. **Photos of transfer proofs and a portal for parents**: neither now. Photos need R2, which this app does not use and which asks every installer for a payment method on Cloudflare; parents send the proof over WhatsApp.
11. **Spreading the revenue** of a package over its months: no; package money stays in the cash book on the day it is received. **WhatsApp reminders** stay `wa.me` links opened by staff.
