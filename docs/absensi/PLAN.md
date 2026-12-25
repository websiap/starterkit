# Absensi Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step.
3. Run `bun install && bun run check && bun run test && bun run build` before continuing.
4. Add short notes under **Log** when a decision changes.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- No remote deploy, secret change, bucket creation, or push without asking the user.
- Each feature follows the starter layering: `contract.ts` → `server.ts` → `AbsensiDb` RPC → thin routes. Add tests in `tests/` for server rules (geofence, late, one check-in per day, ownership).

## Steps

### 0. Preparation
- [x] Create branch `usecase/absensi` from `main`.
- [x] Write SPEC.md and PLAN.md.
- [x] User reviews the spec. Decided: no import of old data.

### 1. Master data (admin)
- [x] Migration `absensi_0001_master_data`: `employees`, `shifts`, `locations`, `employee_locations`, `settings`.
- [x] `shifts` and `locations` CRUD in `/admin` with the DataTable. A shift in use cannot be deleted; deleting a location releases its employees.
- [x] `employees` admin page: create user + profile together (temporary password), edit, assign shift and locations, reset password and deactivate through the users API.
- [x] Settings page: late tolerance, timezone (WIB, WITA, WIT).
- [x] Tests (`tests/master-data.test.ts`): validation, no orphan account on failed create, list search/sort/filter, admin-only access.
- [x] Checked in a browser on a fresh local database: list, create, edit prefill, and the other three pages render and save; console clean.

### 2. Attendance core (no photo yet)
- [x] Migration `absensi_0002_attendance`.
- [x] `check-in` / `check-out` with geofence over all assigned locations and server-side late flag.
- [x] `/app` home: today's status, live clock, live distance to the nearest location, check-in/out button using the browser position the user can see, today's record.
- [x] `/app/attendance` history list (DataTable; the search box matches the date, so `2026-11` filters a month; status filter).
- [x] Tests (`tests/attendance.test.ts`, server functions called with a fixed clock): inside/outside radius, multiple locations, late and tolerance, day and overnight shifts, duplicate check-in 409, check-out without check-in, no profile/shift/location, weak GPS, timezone date boundary, forgotten check-out, HTTP flow and history filters.
- [x] Checked in a browser with a stubbed GPS (the browser profile denies location): inside radius, outside radius (server message shown), check-out, history. The history page layout was not checked visually (screenshots failed).

### 2b. Look and feel (taskora identity, mobile employee area)
- [x] Blue theme tokens and Inter in `src/ui/style.css` (light and dark), loading-screen colors in `src/index.tsx`.
- [x] `layout: 'bottom-nav'` in `Shell`, `BottomNavLayout` with an Akun tab; `/app` uses it (the `notes` nav entry is gone from `/app`).
- [x] Home: clock card, status line, Check In / Check Out tiles. History: month navigation and cards.
- [x] Checked in a browser (light and dark): home, history, and the admin pages with the new theme.

### 3. Photos (R2)
- [x] `FILES` R2 binding in `wrangler.jsonc` and the env type; tests use the simulated bucket (`tests/setup.ts` empties it after each test).
- [x] `features/files`: JPEG data-URL parsing (size, signature), store under a random key, stream with safe headers. Migration `absensi_0003_attendance_photos`.
- [x] Selfie is required on check-in and check-out; a refused punch deletes the stored file; the photo route serves the owner and admins only.
- [x] No core middleware exception needed (selfies fit the JSON limit); the exception is deferred to phase 4 for PDFs.
- [x] Selfie dialog: live camera with a file-input fallback, downscale to 640 px JPEG, error shown next to the kept photo; thumbnails on the history cards.
- [x] Tests (`tests/photos.test.ts`): parsing, wrong signature or type, oversize body (413), no leftover file after a refused punch, owner/admin/other/anonymous access, no object key in any response.
- [x] Checked in a browser (headless Chrome has no camera, so the file-input path was used): picture shrunk 1600x1200 → 640x480 (~7 KB), check-in and check-out with photos, refused punch keeps the dialog and photo, history thumbnails.
- [x] Admin setting `allow_photo_upload` (off by default) decides whether the selfie dialog shows "Pilih foto"; with it off the camera is the only way and failures offer a retry. Checked in a browser both ways (setting saved through the settings page).
- [ ] Not tested: the live camera itself on a real device (needs HTTPS on a phone), and deploying with a real R2 bucket.

### 4. Leave and work reports
- [x] Migration `absensi_0004_leave_and_reports`: `leave_requests`, `work_reports`.
- [x] Employee: file a request (type, dates up to 90 days, reason, optional image attachment), list own requests with status. Overlaps with pending or approved requests are refused.
- [x] Admin `/admin/leave`: list opened on pending, filters by status and type, approve or reject once (reject asks for confirmation), view attachment.
- [x] Approved leave blocks check-in on the covered dates; the home screen shows it.
- [x] Work reports (optional, check-out never waits): photo + note, start and end, as two more tiles on the home screen; photos and notes appear on the history cards.
- [x] Attachments are images only (PDF not supported), so the core middleware stays untouched.
- [x] Tests (`tests/leave.test.ts`, `tests/reports.test.ts`, shared setup in `tests/team.ts`): validation, attachment type and size (largest allowed file still fits the body limit), overlaps, own list, admin list and filters, decide once, access rules, no object keys in responses, leave blocking check-in on exactly the covered dates, reports needing an open check-in and sent once, check-out never blocked.
- [x] Checked in a browser: reports flow with check-out and no end report, leave filing with an attachment shrunk 2400x1800 → ~18 KB, overlap message, admin approving through the real UI, and the employee home blocked on a leave day.
- [ ] Not tested: the live camera for report photos on a real device (same caveat as selfies).

### 5. Admin reports and corrections
- [x] Migration `absensi_0005_corrections`: rebuilds `attendance` (coordinates nullable, `corrected_by`/`corrected_at`) and `work_reports` (copied aside first, because dropping the parent would cascade-delete every report), and adds `attendance_audit`. A test seeds an old-shaped database and checks every row, report, link, the foreign keys, and the cascade survive.
- [x] Dashboard summary (present, late, still in, on leave, not here yet, pending leave) with the list of who is not here; the starter's user statistics moved to the Users page and `src/admin/Dashboard.tsx` is gone.
- [x] Attendance report with filters (date range, employee, shift, status, punch, search) through a small opt-in `extra` parameter list in `useDataTable`; detail page with both punches, distances, photos, work reports, and the audit trail.
- [x] CSV export with the same filters, formula-injection protection, quoting, BOM, local times, and a 5,000-row cap that is reported.
- [x] Admin corrections (add a row, change times) with a required reason, recomputed late flag, and audit entries.
- [x] Tests: `tests/csv.test.ts`, `tests/attendance-migration.test.ts`, `tests/admin-reports.test.ts`, `tests/corrections.test.ts`.
- [x] Checked in a browser against the existing dev database (the migration ran in place and kept its rows): dashboard, report with the default month, adding and editing a correction through the real dialogs, detail with the audit trail, the CSV download, and the Users page tiles.
- [ ] Not measured: the CSV export and the report queries against the Free plan's CPU limit on a realistic data size (rows read were measured in phase 10).

### 6. Face verification
- [x] Decided: employees register their own face (once); an admin can reset it; an admin setting `require_face` (off by default) makes verification mandatory for check-in and check-out.
- [x] Migration `absensi_0006_face`: `face_profiles` (descriptor in its own table, 128 numbers, cascade with the account) and `check_in_face` / `check_out_face` distances on `attendance`.
- [x] Server: enroll once, admin reset, verify at punch (geofence first, then the face), the distance stored; the descriptor never leaves the database.
- [x] Client: lazy-loaded library and three models, face check inside the photo dialog (exactly one face, descriptor from the sent picture), enrollment page with consent and three averaged samples, "Wajah saya" in the account menu, home-screen prompt when a face is required but not registered.
- [x] Admin: the setting, a "Wajah" column and "Reset data wajah" on the Karyawan page, verification result on the report detail.
- [x] Tests (`tests/face.test.ts`): descriptor parsing and distance, enroll once, reset, cascade, no descriptor in any response, every punch rule (not enrolled, missing or bad descriptor, same face, inside and outside the threshold, other face, geofence before face, check-out, setting off ignores the descriptor).
- [x] Checked in a browser with the real library and models on a headless Chrome (WebGL backend): the locked home screen, consent-gated enrollment with three samples (about 23 s the first time, which includes downloading the models), check-in with the face detected in about 250 ms, a picture with no face refused, the retake, check-out, the distance on the report detail, the admin reset through the real dialog, and the setting saved from the settings page. The camera was a canvas stand-in that drew an existing test selfie from the dev database; that image stayed in the browser tab and the test employee (and with it the face data) was deleted afterwards.
- [x] Found while testing and fixed: the shutter was enabled before the video had real frames, so tapping it right after "Ulangi foto" captured a black 2x2 picture. `useCamera` now reports `ready` and the shutter and enrollment wait for it.
- [ ] Not tested: a **different** real person being rejected (the server rule is tested with made-up descriptors only; in the browser only the same face and "no face" were exercised, since no second real face was available), speed and accuracy on real phones, low light, glasses and masks, and liveness (none exists).

### 7. Optional extras (not built)
- [x] Decided to skip push notifications, scheduled location pings, the live map, and the PWA (reasons in SPEC). Nothing is half-built.

### 8. Cleanup
- [x] Removed the starter's `notes` example (feature, routes, public page, test, `src/app/Home.tsx`), added `absensi_0007_drop_notes` (the old migration stays because it was applied), fixed the stale CSS `@source` lines, and reworded the user dialogs that mentioned notes. Deleting an account now says it removes the attendance history.
- [x] `APP_NAME` is `Absensi`; the public landing page describes the app. The Worker and package are named `absensi` and the R2 bucket `absensi-files`, like the other use-case branches (`ruang-cms`, `meal-helper`). The object name `main` and the migration tag `v1` are unchanged. (The class was still `Db` here; see the log entry below.) Renaming the Worker changes the local data folder (`.wrangler/state/v3/do/<worker>-AbsensiDb`), so local dev starts with an empty database; the old folder is left in place.
- [x] README: an Absensi section (screens, setup, phone testing, Cloudflare and R2, limits, merging `main`), and the starter lines that no longer applied (example feature, structure, feature template, deploy, new-project step).
- [x] New test `tests/account-deletion.test.ts`: deleting an employee account removes its profile, attendance, reports, audit trail, leave, face data, and sessions, and leaves another employee untouched.
- [x] `bun run deploy` creates the R2 bucket when it is missing (the user asked for this during phase 8): `scripts/r2.ts` with a replaceable runner, tested with a fake `wrangler` in `tests/deploy-r2.test.ts`. **Not run against a real account**: the real `wrangler r2 bucket list`/`create` output, and the first deploy, are unverified (the script does not depend on the list format: it falls back to `create` and accepts "already exists").
- [ ] Not done on purpose: adding `usecase/absensi` to the branch list in **`main`'s** README. That is a commit on `main`; it is for you to make (or ask for). The line is: ``- `usecase/absensi`: Absensi, employee attendance (geofenced check-in with selfie, shifts, leave, reports, optional face verification).``

### 9. Holidays, overtime, and the zaduna-absen import
- [x] Decided (user, 2026-11-08): reverse "no import"; import users, locations, shifts, and all attendance; photos left empty; bcrypt fallback for old passwords; add holidays and overtime. Overtime = computed per attendance row **and** incidental sessions. Holidays also drive the overtime computation. No special Security rule.
- [x] Migration `absensi_0008_holidays_overtime`: `holidays`, `late_min` / `early_min` / `overtime_min` on `attendance`, `incidental_work`.
- [x] `features/attendance/hours.ts` (pure: `workHours`, `isDayOff`, `formatMinutes`), ported from the old `Penghitung`; wired into check-in, check-out, and corrections (`evaluate` replaces `lateAt`). Sunday and listed holidays are never late and count as overtime.
- [x] Holidays: server, `/api/admin/holidays`, `/admin/holidays`, the day-off notice on the home screen (`TodayStatus.day_off`).
- [x] Incidental overtime: server (geofence, face, one session per day, open window), `/api/overtime/*`, `/app/overtime`, `/admin/overtime`, owner-or-admin photos.
- [x] Minutes shown in History, the admin report table, the detail page, and the CSV (three new columns at the end).
- [x] bcrypt fallback in `verifyPassword` (`bcryptjs`), login and "current password" accept short legacy passwords, imported accounts must change their password.
- [x] Import: `scripts/zaduna.ts` (dump parser and plan), `scripts/import-zaduna.mjs` (temporary localhost bridge like `auth:recover`, `--dry-run`, `--remote`), `features/legacy/*` (validation, idempotent batches, `AbsensiDb.importLegacy`, no route).
- [x] Tests: `tests/hours.test.ts`, `tests/overtime.test.ts`, `tests/legacy-password.test.ts`, `tests/legacy-import.test.ts`; `tests/admin-reports.test.ts` updated for the CSV columns.
- [x] Checked against the real backup: a dry run (6 shifts, 2 locations, 16 holidays, 61 accounts, 29,255 attendance rows, 641 overtime rows) and a full import into an **isolated scratch state directory** through the real bridge (nothing was written to the dev database or to production).
- [ ] Not done: the import has not been run on the dev database or on Cloudflare; the new screens (holidays, overtime, minutes in the report) were not opened in a browser; bcrypt's CPU cost on Workers is unmeasured; the imported `late` flag uses the new default tolerance (15 min), not the old app's none.

### 10. Fixes before selling (2026-12-24)
- [x] CSV export reads the rows with one query instead of one per 100 lines (8.1 million rows read became 175,000 for the largest export, see SPEC "Known gaps and limits").
- [x] A check-in after midnight belongs to the day an overnight shift began, so it no longer blocks the next evening's check-in.
- [x] Rows store the shift hours they were recorded under (`absensi_0009`); check-outs, corrections, and the import use them.
- [x] Photos of a deleted account and of a cleared check-out are deleted from R2 (`photo_trash`, `userDeleted`); the Backup page says photos are not in the file.
- [x] "Koneksi MCP" is no longer a tab for employees.
- [ ] Not done: dependency updates (`bun audit` lists advisories for hono and react-router, which the starter pins), a test on real phones, a deploy with a real R2 bucket, CPU time on Workers.

### 11. Monthly recap (2026-12-24)
- [x] `/admin/recap` with month navigation, a total line, a link from each name to that employee's days in Laporan, and a CSV export. Tests: `src/features/absensi/recap.test.ts`, one of which compares it with the employee's History page.

### 12. Release 0.2.0 (2026-12-24)
- [x] Tag `absensi/v0.2.0` with phases 10 and 11 and the starter's changes since 0.1.0. The installer package was built and its catalog fields checked before tagging.

### 13. Demo data and menu groups (2026-12-24, released in 0.3.0)
- [x] The admin sidebar is grouped: Kehadiran, Data master, Sistem.
- [x] `bun run seed` (SPEC, "Demo data"). Tests: `src/features/absensi/demo-data.test.ts`.
- [x] The local import works again: since the starter's plugins, `src/server/db.ts` needs Vite, so the wrangler bridge could no longer host it. Local imports now go through `bun run dev`.
- [x] Laporan and Lembur: all filters on one row, dates as one button (`src/features/common/PeriodFilter.tsx`).
- [x] Period end day (user, 2026-12-24: their office closes on the 24th, so 25–24). Closing a period, which would freeze its numbers after payday, was offered and left for later.
- [x] A shift set that divides 24 hours (user, 2026-12-24). A set that stays linked, a handover overlap, and rotating schedules were offered or mentioned and left for later.
- [x] Fixed: a check-in in the evening before a 00:00 shift was filed under that evening, 1430 minutes late, and the next one was refused.
- [ ] `bun run seed -- --remote` against a deployed app.

### 14. Leave and dashboard fixes (2026-12-26, released in 0.3.0)
- [x] An admin can take back an approved leave, and an employee can withdraw a pending request. Before, a leave approved by mistake blocked check-in and a new request on its dates, with no way out.
- [x] The dashboard follows each employee's own work date, so a night shift stays present after midnight, and counts nobody as "not here yet" on a Sunday or holiday.
- [ ] Offered next (not decided): a minimum or approval for overtime, employees asking for a correction themselves, employee import from CSV, leave balances, a photo retention period.

### 15. Work days per shift (2026-12-26, released in 0.3.0)
- [x] Migration `absensi_0010_work_days`: `shifts.work_days` (default Monday to Saturday, as before) and `work_day_history`.
- [x] Late, overtime, the dashboard, the recap, and the employee's History follow the days of the employee's shift on that date.
- [x] The shift dialog picks the days (also for a 24-hour set) and, when people already work the shift, the date a change applies from.
- [x] Tests: `src/features/absensi/work-days.test.ts`.
- [ ] Not built: working public holidays as ordinary days, and schedules that rotate by date.

### 16. Repairs for payroll (2026-12-26, released in 0.3.0)
- [x] Migration `absensi_0011_admin_repairs`: `shift_hours_history`, `attendance_deletions`, `incidental_work_audit`.
- [x] An admin can delete a row they added by mistake, with a reason that stays on record.
- [x] An admin can fill in or change the times of incidental overtime; the recap counts sessions never finished.
- [x] "Hitung ulang" in the recap applies a late holiday or backdated work days to stored minutes, after a preview.
- [x] A row added for an earlier date uses the shift the employee had then.
- [x] Tests: `src/features/absensi/admin-repairs.test.ts`.
- [ ] Not built: remembering the old hours when a shift's own hours are edited.

### 17. Release 0.3.0 (2026-12-26)
- [x] Tag `absensi/v0.3.0` on `d72a87580` with phases 13 to 16. CI passed on that commit; the installer package was built and its catalog fields checked before tagging.

### 18. Employee home screen (2026-12-26, released in 0.4.0)
SPEC, "The day card". From the user's mockups for the old app ("Alur Absen Pegawai" and "Saat absen tidak berjalan normal", 2026-11).
- [x] The day card: check-in, check-out, and overtime as steps with their times, one active button.
- [x] A check-out after midnight says which day's shift it closes; after a night shift the screen says it is complete.
- [x] Overtime on the home screen: its duration while it runs, "Mulai lembur" after check-out.
- [x] One selfie closes check-out and running overtime, in one RPC method (`absensiCheckOutWithOvertime`).
- [x] Tests: `src/features/absensi/day-card.test.ts`, `punch-state.test.ts`.

### 19. Exceptions and "Perlu dicek" (2026-12-26, released in 0.4.0)
SPEC, "Exceptions".
- [x] The user agreed to the four rules (approval before it counts; a rejected day is empty and may be tried again; for check-in, check-out, and overtime; no punch without a position).
- [x] Migration `absensi_0012_exceptions`: `punch_requests`, `problem_reports`, and the photo trigger.
- [x] A punch outside the radius is sent with a reason and waits for an admin; the setting `attendance.allowOutside` turns it off.
- [x] "Lapor ke admin" when the position, camera, or face check fails, and for a forgotten check-in or check-out.
- [x] `/admin/review` ("Perlu dicek"): approve, reject with a note, correct from a report, fill in forgotten overtime. The count stands in the top bar, not in the menu: the starter's sidebar has no place for one.
- [x] Exit: `src/features/absensi/review.test.ts` shows that a waiting or rejected punch never reaches the report, recap, or CSV, and that an approved one gives the same row as an ordinary punch at that time.
- [x] Looked at in a browser with a stand-in GPS, camera, and face: a check-in and check-out from outside, approved together; a report turned into a correction; both dialogs on a 375 × 667 screen.
- [ ] Not tried: a real phone; rejecting, and a waiting overtime end, in the browser (covered by tests of the API only).
- [ ] Not planned: employees changing their own shift.

### 20. Release 0.4.0 (2026-12-26)
- [x] Tag `absensi/v0.4.0` on `f5af9a03c` with phases 18 and 19 and the starter up to `f549529e7`. CI passed on that commit; the installer package was built and its catalog fields checked before tagging.
- [ ] Not tried: a real phone, and an upgrade of an installed 0.3.0.

## Log

- 2026-12-26: Released `absensi/v0.4.0`. Upgrading from 0.3.0 runs migration `absensi_0012`; there is no way back to 0.3.0 after it.
- 2026-12-26: Released `absensi/v0.3.0`. Upgrading from 0.2.0 runs migrations `absensi_0010` and `absensi_0011`; there is no way back to 0.2.0 after them.
- 2026-12-26: The user dropped the rule against `Co-Authored-By` lines in commits.
- 2026-12-24: Released `absensi/v0.2.0`. Upgrading from 0.1.0 runs migration `absensi_0009`; there is no way back to 0.1.0 after it.

- 2026-11-08: The Durable Object class is renamed from the starter's generic `Db` to `AbsensiDb`, named after the project. Safe because nothing was deployed yet; after a first deploy the same rename needs `renamed_classes` in the Wrangler migrations. The change touches `wrangler.jsonc`, `src/server/db.ts`, `src/index.tsx`, `src/cloudflare-env.d.ts`, and the two bridge scripts, which now read the class name from `wrangler.jsonc`. Local dev data moves to `.wrangler/state/v3/do/absensi-AbsensiDb`; the old `absensi-Db` folder is left in place. `main` still says "do not rename"; changing that is a separate commit on `main`.

- 2026-11-08: Phase 9. The backup turned out to hold 14 former employees with attendance but no account; they are imported as inactive accounts. It also holds 90 duplicate (employee, day) rows and one row dated 2026-12-26 (after the backup date), both dropped and reported. `tb_user.shf` is the shift *category* ('Shift'), not the shift name, so each employee's shift comes from their most used shift in the last 90 days.

- 2026-11-08: Phase 8 done. Phase 7 was skipped by decision. The branch is complete for the core flow; what was and was not verified is listed per phase above and collected in SPEC "Known gaps and limits".
- 2026-11-08: Phase 6 decisions: self-enrollment (the user agreed to the recommendation), and the `require_face` setting covers both punches because taskora verified check-in and check-out alike. The face library is `@vladmandic/face-api`, not the unmaintained `face-api.js`.
- 2026-11-08: Phase 5 found and fixed a phase 1 bug: `isIsoDate` threw (HTTP 500) on impossible dates such as month 13; it now returns false, with regression cases in the employee, leave, and correction tests. The dev database showed a real selfie and GPS fix from a real device (a check-out by `bobby`), so the live camera and GPS work on a real device at least once.
- 2026-11-08: Phase 4 decided: leave attachments are images only (no core exception), a leave decision is final, reports are optional. Employees see their newest 100 leave requests; add paging if that ever matters.
- 2026-11-08: By the user's decision the photo-picking option is off by default and admin-configurable. It only changes the dialog; the server cannot enforce camera-only.
- 2026-11-08: Phase 3 chose base64-in-JSON for selfies, which removed the planned middleware exception. Known gap: R2 objects of a deleted user are not removed (see SPEC).
- 2026-11-08: Compared with the taskora frontend after phase 2. Adopted its identity and mobile employee layout (see SPEC, Look and feel). Work reports stay optional by the user's decision.
- 2026-11-08: Decided that admins only manage data and cannot check in. The home screen says so for an account without an employee profile.
- 2026-11-08: Fixed during phase 2: the 24-hour circle for lateness is only used for shifts that end the next day; a day shift compared on a circle treated a 20:30 check-in as early.
- 2026-11-08: Phase 1 touches two core files minimally: `src/server/migrations.ts` and `src/server/db.ts` (append-only), and `auth/admin/UserDialogs.tsx` (`FormDialog` is exported and `ResetPasswordDialog` takes `Pick<AuthUser, 'id' | 'username'>`). Admins have no employee profile, so they cannot check in; revisit in phase 2 if that is needed.
- 2026-11-08: Spec drafted. Login uses username (no email). Face verification moved to the last core phase. Photos moved to their own phase 3 because they need R2 and a core middleware exception.
- 2026-11-09: The attendance settings moved onto the starter's settings engine (docs/settings/). `features/settings/{contract,server,admin}` and `PUT /api/admin/settings` of this branch are gone in favour of the engine's; the four values are now the settings `attendance.lateToleranceMin`, `attendance.timezone`, `attendance.requireFace`, `attendance.allowPhotoUpload` (`features/attendance/settings.ts`, section "Absensi"). Code keeps calling `getSettings(sql)` (`features/attendance/config.ts`), which returns the same object as before; the admin screens that format times use `useSettings()` (`features/attendance/admin/useSettings.ts`). `TIMEZONES`, `localInputToUtc`, and `utcToLocalInput` moved to `features/common/time.ts`. **Baseline reset** (decided by the user, nothing was deployed): `absensi_0001_master_data` no longer creates or seeds the old `settings (key, value)` table, and the starter's `0004_settings` comes before it in the list. A local database that applied the old version fails at `0004_settings` ("table settings already exists"): delete `.wrangler/state/v3/do/absensi-AbsensiDb`.

