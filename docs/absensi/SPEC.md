# Absensi Spec

Status: agreed 2026-11-08; built through phase 6 and cleaned up in phase 8 (phase 7 was not built). Progress and evidence live in [PLAN.md](./PLAN.md).

Branch `usecase/absensi` rebuilds the PHP/MySQL app `taskora-absen` (and, from 2026-11-08, takes over the data and the holiday and overtime features of `zaduna-absen`) (employee attendance) on this starter. Core files stay as in `main`; everything new lives in `features/<name>/`, `routes/**`, and migrations prefixed `absensi_`. Merge `main` into this branch regularly.

## Goals

- Employees check in and out from `/app`, only inside an assigned work location (geofence), with a selfie.
- Admins manage employees, shifts, locations, leave, corrections, and reports from `/admin`.
- Runs on the Cloudflare Free plan: one Durable Object SQLite database, R2 for photos, no email.
- Face verification is added in the last phase, without changing the attendance flow.

## Non-goals

- No payroll. `gaji_pokok` (base salary) is stored for admins only; nothing computes with it.
- No email, no self-service "forgot password" (admins reset passwords; `bun run auth:recover` covers the last admin).
- No public signup (the setting `auth.publicSignup` stays off).
- No automatic sync with the old MySQL database. There is **one** import, from the `zaduna-absen` backup, run by an admin with a script (see "Import from zaduna-absen"). The earlier decision (2026-11-08) to start empty was reversed the same day at the user's request. Nothing from `taskora-absen` is imported.

## Language

Same as the starter: code, comments, docs in English; UI text and API errors in Indonesian. Feature and table names are English.

## Auth and roles

- Login is **username + password** (the starter's flow, unchanged). The old `email` column is dropped.
- `super_admin` → `admin`, `staff` → `member`. The first account is created in `/setup` and becomes `admin`.
- Admins create employees in `/admin` with a temporary password (forced change on first login), as the starter already does.
- `status_karyawan` (Aktif / Tidak Aktif) maps to `users.active`. Deactivate, never delete, so attendance history stays.

## Data model

Migrations are named `absensi_0001_*`, appended after the starter's. Times are stored as UTC ISO strings (`strftime('%Y-%m-%dT%H:%M:%fZ','now')`). The attendance **date** is a local date string (`YYYY-MM-DD`) computed in the app timezone; for an overnight shift it is the day the shift began (see Attendance rules).

| Table | Replaces | Notes |
|---|---|---|
| `employees` | `karyawan` (profile part) | `id` PK, `user_id` unique → `users` (cascade), `name`, `position`, `phone`, `address`, `joined_on`, `shift_id`, `base_salary` (admin-only), `face_descriptor` (phase 6) |
| `shifts` | `jadwal_shift` | `name`, `start_time`, `end_time` (`HH:MM`), `work_days` (weekday digits, `0` is Sunday; `12345` is Monday to Friday) |
| `work_day_history` | – | The work days that applied to an employee until a date, kept when a shift's days or the employee's shift change |
| `shift_hours_history` | – | The shift hours an employee worked until a date, kept when they move to another shift |
| `attendance_deletions` | – | Rows an admin had added and then deleted: times, admin, and reason |
| `incidental_work_audit` | – | Corrections of incidental overtime: old and new times, admin, and reason |
| `locations` | `lokasi_kerja` | `name`, `latitude`, `longitude`, `radius_m` |
| `employee_locations` | `penugasan_lokasi` | `(user_id, location_id)` unique |
| `attendance` | `absensi` | One row per `(user_id, date)` (unique). `check_in_at`, `check_in_lat/lng/photo`, `check_out_at`, `check_out_lat/lng/photo`, `late` flag, `late_min`, `early_min`, `overtime_min`, `location_id`, `shift_start` / `shift_end` (the hours the row was recorded under). The redundant `status` enum is dropped (derive from `check_out_at`). |
| `leave_requests` | `pengajuan_izin` | `type` (annual, sick, special), `start_date`, `end_date`, `reason`, `attachment`, `status` (pending, approved, rejected), `decided_by` |
| `work_reports` | `laporan_kerja` | Photo + note, linked to an attendance row; `kind` start or end |
| `holidays` | `tb_libur` (zaduna) | `date` PK, `name`. The weekly day off of each shift is in `shifts.work_days`. |
| `incidental_work` | `tb_simks` (zaduna) | "Lembur insidental": one session per `(user_id, date)` with `instruction`, `detail`, start and end time, fix, selfie, and face distance. |
| `settings` (the starter's settings engine, `docs/settings/SPEC.md`) | `pengaturan_aplikasi` | Rows for `attendance.lateToleranceMin` (15), `attendance.timezone` (`Asia/Jakarta`), `attendance.requireFace` (off), `attendance.allowPhotoUpload` (off), `attendance.allowOutside` (on). A missing row means the default declared in `features/attendance/settings.ts`. |
| `punch_requests` | – | A punch outside the radius that waits for an admin, or its decision (see "Exceptions"). |
| `problem_reports` | – | "Lapor ke admin": a punch that failed or was forgotten, and how it was handled. |
| `location_pings` | `pelacakan_lokasi` + `log_lokasi` | The two old tables hold the same data; merged. Phase 7. |

The old global `jam_masuk` / `jam_pulang` settings are dropped: the shift is the only source of work hours. An employee without a shift cannot check in.

## Look and feel

Decided 2026-11-08, after comparing with the `taskora-absen` frontend (which the first two phases had ignored):

- **Identity from taskora**: blue primary (`#2563eb`, taskora's `primary-600`), Inter, soft rounded cards. Set once as theme tokens in `src/ui/style.css`, so `/admin` gets it too. Dark mode keeps working.
- **Employee area (`/app`) is mobile-first**: `Shell` gets a `layout: 'bottom-nav'` option (`src/ui/BottomNavLayout.tsx`): one narrow column, centered on wide screens, with a fixed bottom bar (Absen, Riwayat, Lembur, Izin, and an Akun tab that holds password, theme, and logout; pages the starter adds to `/app`, such as Koneksi MCP, are only in an admin's Akun menu). The home screen shows the time and **the day as steps with one primary button** (see "The day card"; the button is Check In, then Check Out; changed on 2026-11-12 from a 2x2 grid of colored tiles, which gave four equal-weight actions and failed text contrast). When the button cannot be pressed, the reason (no shift, no location, face not registered, location denied or too weak) sits right under it, with a retry or a link. Check-out always asks for confirmation, and warns when it would be recorded as leaving early and when the end report was not sent. History is a month-at-a-time list of cards, not a table. Since 2026-11-12 it lists **every day** of the month up to today: days with attendance as full cards, and days without as one line each: a day off (Sunday or a listed holiday, by name), approved leave (by type), or "Tanpa catatan absen" for a past work day with nothing recorded. It is deliberately not called absent, because an admin may still add a correction. Today is never shown as missing, because it is not over yet. Days before the employee's start are not listed. That start is the earliest attendance, or without one the day the profile was created, and never before `joined_on`, so joining years before the app does not fill old months. A summary on top counts days present, late, overtime, leave days, and days without a record. The extra data comes from `GET /api/attendance/calendar?month=YYYY-MM` (the month's holidays, the employee's own approved leave, and the start date).
- **The day card** (`features/attendance/app/DayCard.tsx`, since 2026-12-26, from the user's mockups for the old app): check-in, check-out, and incidental overtime as steps. A finished step shows its time, the active one holds the primary button with its reason or location line. Work reports stay below it.
  - Around midnight the shift may belong to another date than today. The card is then titled with that date, its times carry the weekday, and the check-out dialogs name the shift ("Untuk shift Kamis, 12 November 2026, masuk Kam 21:50"). `work_date` in `/api/attendance/today` is the date a check-in now belongs to.
  - After a night shift the screen already offers the next check-in, so `previous` adds a line that the last shift is complete, for 12 hours.
  - Overtime shows its duration while it runs, and "Mulai lembur" is offered after check-out. The Lembur page stays, for starting, finishing, and the history.
  - Checking out while overtime runs offers "Selesaikan lembur sekaligus", ticked (`finish_overtime: true`). One request closes both at the same moment, or neither. The selfie is stored twice, once for each row: the triggers delete a photo with its row, so two rows must not share a key.
- **Admin area (`/admin`) keeps the starter's sidebar and tables.** The sidebar is grouped: Menu (Dashboard), Kehadiran (Laporan, Rekap bulanan, Izin, Lembur), Data master (Karyawan, Shift, Lokasi, Hari libur), and Sistem (the starter's entries).
- No taskora code is copied: the stacks differ (React 18, Tailwind 3, axios, localStorage JWT versus React 19, Tailwind 4, shadcn, cookie sessions), so the design and flows are rebuilt on the starter's components.

## Work reports

Taskora gates check-out behind two photo reports (start and end of work). Decision: **reports are optional**; check-out never waits for them.

- Each attendance row can hold one `start` and one `end` report: a photo (back camera, at most 1024 px and 300 KB) and a note (at most 500 characters, optional). Sent once per kind, and only while the check-in is open (before check-out).
- On the home screen they are a card under the primary button ("Laporan kerja · opsional") with a send button per report while the check-in is open, and "Terkirim" once sent. History cards show the report photos and notes.
- Photos are served at `/api/attendance/:id/report-start` and `/report-end` with the same access rule as selfies. The same photo dialog and the `allow_photo_upload` setting apply.

## Leave

- An employee (not an admin) files a request: type (annual, sick, special), start and end date (at most 90 days), a reason, and an optional **image** attachment. Images are shrunk in the browser (at most 1600 px and 330 KB, about 440 KB as base64, which still fits the 512 KiB JSON limit), so **no core middleware exception is needed**. **PDFs are not supported**; this is stated in the form.
- Requests start `pending`. An admin approves or rejects a pending request once. A mistaken rejection is fixed by filing again. A mistaken approval is taken back by an admin ("Batalkan persetujuan", `DELETE /api/admin/leave/:id/approval`, added 2026-12-26): the request becomes rejected and its dates are free again; past work days without attendance then count as "Tanpa catatan". It is a separate action, so a rejection sent from an outdated list never undoes an approval. An employee can withdraw their own request while it is pending (`DELETE /api/leave/:id`), which deletes the row and its attachment. A new request may not overlap another one that is pending or approved (a rejected one frees its dates).
- Approved leave **blocks check-in** on every date it covers (409 with the leave type and end date), and the home screen shows it instead of the check-in prompt. A day on which the employee already checked in keeps its attendance.
- Employees see their own requests (newest 100) with a status badge and can open their attachment; admins see all requests in `/admin/leave`, opened on the pending ones, with filters by status and type. Attachments are served only to the owner and admins, never by key.
- Not built: leave balances (annual quota) and notifications.

## Holidays and overtime

Added 2026-11-08, from the old `zaduna-absen` app (`tb_libur`, `Penghitung`, `tb_simks`).

- **Holidays** (`/admin/holidays`): a list of dates with a name. They are a day off for every shift; the weekly day off comes from the shift's work days (below) and needs no entry. Removing a holiday does not rewrite attendance already recorded.
- **Work days per shift** (`shifts.work_days`, added 2026-12-26, `features/shifts/work-days.ts`): the weekdays a shift works; Monday to Saturday by default, which is what every shift had before. An overnight shift counts by the day it begins. Without a shift the default applies.
  - A change does not rewrite the past. Changing a shift's days asks for the date they apply from (default today, never in the future); an employee who moves to another shift keeps the old shift's days until yesterday. `work_day_history` (`features/shifts/rules.ts`) holds what applied before, and backdating a shift's change never reaches the time an employee was on another shift. A first shift applies to all the time before it.
  - Minutes already stored do not change by themselves, also not when the change is backdated: only the recap's work days and missing days follow at once. The minutes follow with "Hitung ulang" (see Monthly recap).
  - Not built: working on public holidays as an ordinary day (they are overtime for every shift), and schedules that rotate by date instead of by weekday (4 days on, 2 off).
- **Late / early / overtime minutes** live on each attendance row (`late_min`, `early_min`, `overtime_min`), computed in `features/attendance/hours.ts` and stored when the row is written: at check-in (late), at check-out (early and overtime), by an admin correction, and by the import. Storing them means a later change of the employee's shift or of the holiday list never rewrites history by itself; an admin can apply a late holiday or changed work days to a period with "Hitung ulang". The row also stores the shift hours it was recorded under (`shift_start`, `shift_end`, since `absensi_0009`), and a check-out or correction computes with those, not with the employee's shift of today. A correction does use today's holiday list and tolerance.
  - Work day: late = minutes after the shift start (the tolerance only decides the `late` flag, not the minutes); early = minutes before the shift end; overtime = minutes after the shift end. A shift that ends after midnight is handled on one continuous timeline, so the old app's special case ("early more than an hour on a shift ending after 23:00") is not needed.
  - Day off (a holiday, or a weekday the shift does not work): never late or early, and the **whole stay is overtime**. Check-in is allowed.
  - Without a shift only a day off yields overtime.
  - The old "points" (`hitungPoin`) are not carried over, and neither is its rule that Security staff have no holidays: every employee is treated alike.
- **Where it shows:** the home screen says when today is a day off; History cards, the admin report table and detail page, and the CSV (three extra columns at the end: Telat, Pulang cepat, Lembur, in minutes).
- **Lembur insidental** (`/app/overtime`, `/admin/overtime`): overtime an employee starts and finishes on their own, as in the old app. Starting needs an **instruction** (who asked and for what, at most 500 characters), a selfie, and a GPS fix inside an assigned location; finishing needs a selfie and a fix. One session per employee per local date; a session started before midnight can be finished after it (the same 20-hour open window as attendance). Face verification applies when `require_face` is on. Photos are served only to the owner and admins, at `/api/overtime/:id/start` and `/end`. This overtime is separate from the minutes above and is not added to them.
  - **Correction by an admin** (`PUT /api/admin/overtime/:id`, since 2026-12-26): fills in an end the employee forgot, or changes the times, with a reason. The rules for times are those of an attendance correction; a finished session cannot be reopened. Each correction is kept in `incidental_work_audit`. A session open for more than 20 hours shows as "Lupa selesai", and the recap counts it in a column of its own, because it adds no minutes.
- Not built: approval of overtime, rates or payroll (no payroll), and the old Saturday hours (`sabtu_in` / `sabtu_out`: a shift has one pair of times).

## Demo data

`bun run seed` fills an app without employees with fictional data for a trial or a demo: 13 employees (one joined and one left on the way), three shifts (one overnight), two locations, the holidays with a fixed date, and attendance from the first of the month two months back until now, with leave requests (three still waiting) and incidental overtime.

- The data (`scripts/demo-data.ts`, pure and tested) goes in through the import below, so rows look like real check-ins, not like corrections by an admin. It needs `bun run dev` running and an admin account; `--remote` fills a deployed app.
- It refuses to run when an employee exists, and stops before writing attendance when a demo username is taken. There is no command that removes the data: use a separate install for demos.
- Every active demo employee gets one starting password (`DEMO_PASSWORD`, required with `--remote`) and must replace it at the first login.
- Not in it: selfies, faces, work reports, and movable holidays. The times are WIB; the two locations are examples, so move one before trying a real check-in.

## Import from zaduna-absen

A one-time import from the old app's phpMyAdmin dump, run by an admin: `bun scripts/import-zaduna.mjs <dump.sql> [--dry-run] [--remote]`.

- **How it runs.** The script parses the dump, converts it into batches (`scripts/zaduna.ts`, pure and tested), and delivers them to `AbsensiDb.absensiImportLegacy` (`scripts/deliver.mjs`). For the local database it goes through the running `bun run dev`, signed in as an admin (`--username`, `ADMIN_PASSWORD`, `--url`), to `POST /api/admin/import`, a route that exists **in development only**: the build turns it into a 404. With `--remote` it goes through a temporary Worker that listens on 127.0.0.1 with a one-time secret. **A deployed app has no import route.** The server validates every row again (`features/legacy/server.ts`) and the import is idempotent: existing rows are skipped, so an interrupted run is simply repeated. `--dry-run` only reads the dump and prints the counts.
- **What is imported:** shifts, locations, holidays (`sttus = Libur`), accounts (`tb_user` as members with a profile, `tb_admin` as admins), all attendance, and incidental overtime (`tb_simks`).
- **What is not:** photos (the selfie columns stay empty), `tb_gaji` (payroll), `tb_cuti` (leave), `tb_profile`, `tb_jabatan` (positions are copied onto each employee instead).
- **Passwords.** The old bcrypt hashes are stored as they are. `verifyPassword` recognises `$2y$`/`$2a$`/`$2b$` and checks them with `bcryptjs`; the first successful login replaces the hash with PBKDF2. Imported accounts have `must_change_password = 1`, so the first login forces a new password of at least 12 characters. Login (and the "current password" field when changing it) accepts a password of any length from 1 to 128, because old passwords can be short; new passwords still need 12 or more. Cost: bcrypt (cost 10) runs in JavaScript, about 70 ms measured on a laptop, **once per account**; it was not measured on Workers. On the Free plan's 10 ms CPU limit a first login may fail with a CPU error; the Paid plan's limit is far higher. If that happens, reset those passwords from Pengguna instead.
- **Usernames** are lowercased (`IVO-01` → `ivo-01`; login is case-insensitive). The app requires 3–40 characters of `a-z0-9_-`.
- **Former employees.** The dump holds attendance of people who no longer have an account (14 of them). They are imported as **inactive accounts without a password**, so their history is kept and they cannot log in.
- **Shift per employee.** The old app lets employees pick a shift every day; here an employee has one shift. The import gives each employee the shift they used most in the 90 days before their last attendance. Each imported attendance row keeps the hours it was recorded under, because the minutes were computed from the row's own `jammasuk` / `jampulang`. Employees who rotate shifts need a way to choose the shift per day; that is not built.
- **Work locations.** Each employee gets the location in `tb_user.lok`. `tb_lokasi.aktif` is not carried over (an inactive location is imported as a normal one), and radii are limited to 10–5000 m.
- **Attendance rules applied:** rows without a check-in flag and rows dated after `--until` (default today) are skipped; a second row for the same day is dropped (the one with a check-out wins); a check-out of `00:00:00` or equal to the check-in means "none"; a check-out earlier than the check-in is the next morning; a fix of 0,0 is empty; times are read in WIB (`--timezone-offset` changes it); `late` is set when late minutes exceed the default tolerance of 15 (the old app had no tolerance and no flag).

## Admin dashboard, reports, and corrections

- **Dashboard** (`/admin`) replaces the starter's user statistics (they moved to the Users page). It shows now, with today's local date: present (with how many are late and still in), on leave, off, and not here yet, plus the employees who have neither checked in nor an approved leave, and the number of pending leave requests. Present, off, on leave, and not here yet partition the active employees: someone on approved leave who also has attendance counts as present only, and a day off wins over leave. Each employee is looked at on their own work date, by the rules of their home screen (since 2026-12-26): at 01:00 the 22:00 shift still belongs to yesterday, an open check-in counts until it is closed (at most 20 hours), and nobody is "not here yet" on a holiday or a weekday their shift does not work. The report link of the tiles covers the dates of the check-ins counted, so around midnight it can list more rows than the tile says. "Not here yet" is not "absent": a shift may not have started. Tiles link to the filtered report.
- **Report** (`/admin/reports`, API `/api/admin/reports`) lists attendance per day for active and inactive employees, newest first, opened on the current month. Filters, all on one row above the table: date range (`from`, `to`; one button with presets), shift (one or more), status (on time or late), and punch (still in or done). There is no employee picker (the search box finds a name); a link with `employee`, such as the monthly recap's, shows the name as a chip that can be removed. The incidental overtime page has the same date button and opens on the current month too. The shift filter uses the employee's **current** shift: rows do not remember the shift they were recorded under. The detail page shows both punches (time, coordinates with a map link, distance from the location's center, selfie), the work reports, and the audit trail.
- **Monthly recap** (`/admin/recap`, API `/api/admin/recap?month=YYYY-MM`, CSV at `/export`; added 2026-12-24): one line per employee for payroll. Work days, days present (and how many on a day off), days and minutes late, minutes left early, check-ins never checked out, approved leave per type, work days without a record, overtime, and incidental overtime.
  - **Period end day** (setting `attendance.periodEndDay`, added 2026-12-24; default: end of the month, else 1–28): the last day that counts, to match the payday. With 24, "Desember 2026" is 25 November to 24 December: a period is named after the month it closes in. The recap, its CSV, and the employee's History page use it, and Laporan and Lembur open on the period running now and offer "Periode ini" and "Periode lalu" in their date menu (`periodOf` and `periodAt` in `attendance/month.ts`). Changing it recomputes older periods too; nothing is frozen, so the exported CSV is the record of what was paid.
  - Days are counted by `monthDays`, the function behind the employee's own History page, so both show the same numbers. A month still running is counted up to today.
  - Late minutes come only from days flagged late (past the tolerance). Overtime and incidental overtime are separate columns, because their hours may overlap.
  - Inactive employees are listed only in months with attendance or incidental overtime, and counted up to their last attendance: the day they left is not recorded.
  - **Recompute** ("Hitung ulang", `GET` and `POST /api/admin/reports/recompute`, since 2026-12-26): for one period, lists the rows whose stored late, early, and overtime minutes no longer follow from the holidays and work days as they are now, and stores the new ones when the admin agrees, with an audit entry per row. Needed after a holiday was entered late, removed, or a shift's work days were changed from an earlier date. It uses the hours each row was recorded under, and does not judge an old day again by a tolerance changed since. A row that does not know its hours (before `absensi_0009`, or without a shift) changes only when it falls on a day off.
  - It holds no pay: `base_salary` is not shown and nothing is computed from it.
- **CSV export** uses the same filters, oldest first, UTF-8 with a BOM, times as wall-clock in the app timezone, duration in minutes. Cells that start with `=`, `+`, `-`, `@`, a tab, or a carriage return get a leading apostrophe so a spreadsheet never runs them. It stops at 5,000 rows and says so in a response header; the page warns about the limit. The cap is a guess at what one Free-plan request can do: it has not been measured against the 10 ms CPU limit.
- **Corrections** are admin-only and change **times only**: add a row for a day with no attendance, or change the check-in and check-out times of an existing row (clearing the check-out reopens it and drops that punch's fix and selfie reference). A correction has no GPS fix and no selfie. Times are wall-clock in the app timezone, may not be in the future, the check-out must be after the check-in, and the stay at most 24 hours. The late flag and the minutes are recomputed from the new times, with the hours the row was recorded under. A reason is required. Every correction appends an audit entry (admin, time, reason, old and new times); the row keeps `corrected_by` and `corrected_at` for the badge.
- A row added for an earlier date uses the shift the employee had then: `shift_hours_history` keeps the hours of a shift they left (since `absensi_0011`; earlier moves are not known). Editing the hours of a shift itself is not remembered: a row added afterwards, for any date, uses the new hours.
- **Deleting** (`DELETE /api/admin/reports/:id`, since 2026-12-26): only a row an admin added and the employee never touched (no punch, no work report), with a reason. Deleted rows are listed under the report (`attendance_deletions`). An employee's own attendance cannot be deleted, only corrected.
- Clearing a check-out deletes its selfie from R2.

## Attendance rules

- **Check-in** needs coordinates, a selfie (from phase 3), and an assigned location. The server computes the haversine distance to **every** assigned location and accepts if any is within its radius. Outside every radius the punch is sent to an admin with a reason (see "Exceptions"), or refused when the setting is off. (The old code only looked at one arbitrary assignment.) The matched `location_id` is stored.
- **Late** = check-in local time is later than `shift.start_time + late_tolerance_min`. The server decides, never the client. (The old code never set `status_masuk` on check-in.) A day shift compares on the same day; a shift that ends the next day (end before start) compares on a 24-hour circle, so 01:00 against a 22:00 start is late.
- **Shift set** (`/admin/shifts`, "Tambah shift", "Set 24 jam"; API `POST /api/admin/shifts/set`): from a start time and a number of parts (2 or 3 by button, or typed, 2 to 12), the form creates equal shifts (rounded to the minute) that together cover 24 hours. The server computes the hours. The shifts are not linked afterwards: each is changed and deleted on its own. Overlap for a handover and rotating schedules are not built.
- **Overnight shifts**: a check-in after midnight but before the shift ends belongs to the day the shift began (`shiftDate` in `hours.ts`). Someone who arrives at 00:20 for a 22:00 shift is late for yesterday's row and can check in again tonight. A shift that starts at or soon after midnight has the opposite case: a check-in up to 4 hours before its start, on the evening before, belongs to the next day (23:50 is early for tomorrow's 00:00 shift). Approved leave and days off are looked up on that same date, and an admin's correction is dated by the same rule. Up to version 0.2.0 such an evening check-in was filed under the evening's date, about 24 hours late; stored rows are not changed, and an admin repairs one by correcting its check-in to 00:00.
- **GPS accuracy**: a fix reported as worse than 200 m is refused (422), so a weak indoor fix cannot pass or fail the geofence by chance. A missing accuracy value is accepted.
- **Open check-in**: a check-in without a check-out stays "open" for 20 hours. Check-out and the home screen use it, which covers shifts that end after midnight. After 20 hours a forgotten check-out no longer blocks the next day's check-in; the old row stays open until an admin corrects it (phase 5).
- One check-in per local date; a second one returns 409. **Check-out** needs an open check-in for today, the same geofence rule, and a selfie.
- All checks and the write happen in one synchronous `server.ts` function (no `await` between check and write), like the starter's other features.
- Employees on approved leave for a date cannot check in for that date.
- **Admin correction** may create or edit a row with times only (no photo, no geofence). Each correction records `corrected_by` and `corrected_at`.
- Limitation, stated in the UI copy and README: coordinates come from the browser and can be spoofed. The geofence deters honest mistakes and casual cheating; it is not proof. Face verification (phase 6) raises the bar for buddy punching, not for location spoofing.

## Files and photos (R2)

- New Worker binding `FILES` (R2 bucket `absensi-files`). The starter has no R2; this branch adds it to `wrangler.jsonc` and the `Cloudflare.Env` type. R2 must be enabled on the account (free tier). `bun run deploy` creates the bucket when it is missing (`scripts/r2.ts`): it lists first, creates only what is absent, treats "already exists" as success, and stops with a clear message when R2 is not enabled or the account is not signed in. Local dev and tests use a simulated bucket.
- **Selfies travel as base64 inside the normal JSON body.** The browser shrinks the picture to at most 640 px and re-encodes it as JPEG (about 50–100 KB, never more than 250 KB), so it fits the core's 512 KiB JSON limit. **No exception in the core middleware is needed.** (Phase 4 will need one for PDF attachments, or must limit them to images.)
- **Camera only by default.** The selfie dialog offers only the live camera. An admin setting, `attendance.allowPhotoUpload` (Pengaturan, off by default), adds a "Pilih foto" button that also works when the camera cannot open. It is a display setting, not a security control: the server cannot tell a camera picture from an uploaded one. With it off and the camera unavailable (permission denied, page not on HTTPS), the dialog shows the reason and a retry button.
- The server decodes the data URL, checks the size and the JPEG signature (not the claimed type), stores it under a random key (`attendance/<uuid>.jpg`, never client-chosen), and records only the key. If the punch is then refused (outside the radius, already checked in), the stored file is deleted again.
- Photos are served only through `GET /api/attendance/:id/in` and `/out`, never by key. The owner and admins may read them; anyone else gets 404 (no existence leak). Responses are `image/jpeg`, inline, `nosniff`, `private`.
- Photo storage lives in `features/files/server.ts`, which runs in the Worker (not in `AbsensiDb`): R2 is asynchronous and Durable Object SQL transactions must not await.
- **Deleting photos.** When a row with a photo is deleted (an account's rows go by cascade), or a correction clears a check-out, a trigger queues the R2 key in `photo_trash`; the Worker then deletes the objects and forgets the keys (`emptyPhotoTrash`, called by the plugin's `userDeleted` hook and the correction route). If R2 fails, the keys stay queued for the next call.
- **Backups hold no photos**, only their keys. The admin Backup page says so (`backupNote`).

## Face verification (phase 6)

- **An admin setting decides.** `attendance.requireFace` (Pengaturan, **off by default**): off means a selfie is enough; on means every check-in **and check-out** must match the employee's registered face (taskora verified both). An employee who has not registered a face cannot punch while it is on; the home screen says so and links to registration. Work reports and leave are not affected.
- **Library and models.** `@vladmandic/face-api` (the maintained fork of face-api.js, same model weights). Only three models are served from `public/models/` (about 6.4 MB, cached by the browser after the first use): the tiny face detector, the tiny 68-point landmarks, and the recognition net. The library (about 1.3 MB, 330 KB gzipped) is a separate chunk that loads only when a face is needed, so the employee and admin bundles do not carry it.
- **Self-enrollment, once.** The employee registers their own face at Akun → Wajah saya, with the live camera only (the "pick a photo" setting does not apply). The page explains what is stored and asks for an explicit consent checkbox. Three descriptors are taken half a second apart; they must be within 0.35 of each other (otherwise the capture was poor), and their average is stored. A second registration is refused until an admin resets the face (Karyawan → Reset data wajah), so a taken-over account cannot swap the face.
- **What is stored.** 128 numbers per employee in their own table `face_profiles`, never an image. No API response ever carries them (tests scan the employee, today, history, report, detail, and export responses); admins only see a "Terdaftar / Belum" flag. They are deleted by an admin reset and with the account.
- **Verification flow.** In the selfie dialog the descriptor is computed in the browser from the very JPEG that is about to be sent, and the photo must hold **exactly one** clear face (none, or several, are refused with a clear message and the send button stays off). The server checks the geofence first, then compares with the registered face (Euclidean distance, threshold **0.55**, as taskora) and records the distance on the attendance row. The report detail shows "Wajah cocok (jarak 0.09, batas 0.55)" or "Verifikasi wajah tidak dilakukan".
- **What this does and does not stop.** The match is computed on the employee's device and the server only compares the numbers it receives. It stops casual buddy punching (a colleague's face does not match). It does **not** stop someone who tampers with the app and sends numbers of their own, and there is **no liveness check**, so a photo of a photo may pass. The setting's help text says so.
- Not carried over from taskora: logging in with a face (login stays username and password), and the 15 MB set of unused models.
- Expect the odd false rejection in poor light; the employee just retakes the photo.

## Push notifications, tracking, PWA (phase 7): not built

Decided on 2026-11-08 to skip these optional extras: the core flow is complete without them, and each has a real cost.

- **Web Push** needs a VAPID implementation on WebCrypto (the old PHP library cannot run on Workers) plus a subscription table.
- **Scheduled location pings** would use a Cron Trigger (never a public URL, as taskora's open trigger was), but they raise a privacy question about tracking employees that an employer should answer first.
- **A live map** only makes sense with those pings.
- **A PWA** (manifest and service worker) needs an offline policy: a stale cached app could show a wrong clock or let someone queue a punch.

If one is added later, start from a new SPEC section; nothing in the schema assumes or blocks them.

## What is deliberately not carried over

- `display_errors` on, `error_log` and `debug_cors.php` committed.
- The publicly callable tracking trigger.
- Client-chosen upload file extensions.
- Email-based password reset and PHPMailer.
- `karyawan.push_subscription` living in the employee row (it will get its own table in phase 7).

## Known gaps and limits

Collected here so they are not scattered:

- Photos of accounts deleted, and of check-outs cleared, before migration `absensi_0009` stay in R2: their keys are gone. There is no retention period: photos are kept until the account is deleted.
- Attendance rows from before `absensi_0009` do not know their shift hours; correcting one uses the employee's current shift.
- The report API without a date filter reads about 5 rows per attendance row for its total (150,000 for 30,000 rows; a month of 50 employees reads about 6,000). The page never asks without one: it opens on the current period, also for an address with an invalid range.
- Nothing was measured against the Free plan's 10 ms CPU limit with realistic data (CSV export, report queries, face check is client-side). Rows read were measured on 2026-12-24 with 50 employees and 30,000 attendance rows: a CSV of one month reads 15,000, of three months 45,000, and the largest (5,000 lines, no filter) 175,000, of 5 million a day.
- GPS coordinates can be spoofed, the face match is computed on the employee's device, and there is no liveness check.
- The report's shift filter and shift column use the employee's **current** shift, because a row does not remember its shift (its hours and its late, early, and overtime minutes do not: they are stored).
- There are no leave balances or notifications. An approval taken back shows as a plain "Ditolak"; who approved it first is not kept.
- Employees see their newest 100 leave requests (no paging); pickers in admin dialogs list at most 100 shifts, locations, and employees.
- Leave attachments are images only.
- Nobody is notified: an admin sees a waiting punch or report only when they open the app, and the employee sees the answer on their home screen.
- Imported history has no photos, and employees must register their face again (the old app had none).
- bcrypt for imported accounts runs in JavaScript (see "Import from zaduna-absen"); its cost on Workers is unmeasured.
- Attendance rows from before migration `absensi_0008` have zero late, early, and overtime minutes.
- The live camera was exercised on a headless browser with a stand-in camera, plus one real check-out from a real device found in the dev data; a different real person being rejected by the face match was never tried.

## Feature layout

```text
src/features/
  common/      contract.ts http.ts            (Failure type, input helpers, route helpers)
  employees/   contract.ts server.ts admin/   (admin CRUD, extends users)
  shifts/      contract.ts server.ts admin/
  locations/   contract.ts server.ts admin/
  attendance/  contract.ts server.ts app/ admin/
  leave/       contract.ts server.ts app/ admin/
  holidays/    contract.ts server.ts admin/
  overtime/    contract.ts server.ts http.ts app/ admin/   (lembur insidental)
  review/      contract.ts requests.ts server.ts app/ admin/   (punches outside the area, reports to the admin, "Perlu dicek")
  legacy/      contract.ts server.ts          (one-time import batches, no routes)
  reports/     contract.ts server.ts recap.ts admin/   (summary, detail, monthly recap, CSV)
  attendance/settings.ts config.ts   (the four attendance settings; edited in the starter's /admin/settings)
  files/       server.ts                      (R2 put/get, magic-byte checks)
```

The starter's `notes` example is deleted on this branch (migration `absensi_0007_drop_notes` drops its table). Merging `main` may report conflicts on its files: keep them deleted.

## Exceptions and "Perlu dicek" (phase 19, 2026-12-26)

The user agreed to these rules on 2026-12-26.

- **Punch outside the radius.** The employee picks a reason (Tugas di luar kantor, Lokasi HP meleset, Lainnya; a note is required for the last) and sends the punch with its selfie, fix, and time. It becomes a request that waits for an admin. The setting `attendance.allowOutside` (on by default) turns this off: such a punch is then refused.
  - It applies to check-in, check-out, and the start and end of incidental overtime.
  - Requests live in their own table (`punch_requests`), not in `attendance`. So a waiting or rejected one cannot count anywhere: the report, recap, and CSV never see it. The dashboard, the employee's home screen, and History show it as waiting.
  - **Approving** writes the row with the **original** time, through the same rules as an ordinary punch (`evaluate`). It counts as present only from then on. The report's detail page shows the reason and who approved it.
  - **Rejecting** needs a note, which the employee reads on the home screen. After a rejected check-in the day has no attendance, and they may check in again inside the radius. A decision is final; an admin can still correct times.
  - While a check-in waits, the check-out is sent as a request too, wherever it happens, and both are decided together: there is no row yet to close. The admin's page sends the id of the check-out it showed (`closing_id`), so nobody approves one they have not seen.
- **No position at all** (permission denied, GPS off, a fix worse than 200 m): no punch, because an admin would have nothing to judge. The employee uses "Lapor ke admin".
- **Lapor ke admin** (`problem_reports`, `POST /api/problems`): what failed, the message shown, how often and from when to when it was tried, the kind of device ("Android · Chrome", never the whole user agent), and a note. Also for a check-in or check-out that was forgotten, with the time the employee says. A report is not attendance: the admin makes a correction from it (the form starts with that time), or closes it with a note.
- **Perlu dicek** (`/admin/review`): requests, reports, and incidental overtime never finished (last 45 days), in one list, with the last 50 decided requests. The number waiting stands in the top bar of every admin page and on the dashboard; the starter's sidebar has no place for a count. It is read when a page opens and after a change, not by polling. Leave keeps its own page.
- Request photos are served by `GET /api/requests/:id/photo` to the employee and admins. Approving moves the photo key to the attendance row; a rejected request keeps its photo until the account is deleted.
- **Not planned:** employees choosing their own shift. The shift's start decides who is late, so it needs a rule against picking a later one; shifts here are also not tied to a location, as they are in the old app.

## Open questions

1. Whether a minimum or an approval for overtime after the shift end is needed.
2. How long selfies are kept (now until the account is deleted).
