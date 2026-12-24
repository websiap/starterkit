# Bimbel implementation plan

Status: **done**; no phase is planned. Released: phase C (`bimbel/v0.5.0`), phase B (`bimbel/v0.4.0`), phase A (`bimbel/v0.3.0`), phases 0–9 up to `bimbel/v0.2.1`. The user approved SPEC on 2026-12-23, and phases B and C with their prototypes on 2026-12-24. Phase C is built in two parts: steps 1 to 3 (reviewed and accepted on 2026-12-24, migration 0006 final), then steps 4 to 6.

Requirements and design: [SPEC.md](SPEC.md). Interactive overview and prototypes: [spec-interactive.html](spec-interactive.html), [prototypes/](prototypes/index.html).

## Execution rules

- Work on `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`. Project code lives in `src/features/bimbel/` and `src/project/`; never edit a file that comes from `main` except the shared files listed in AGENTS.md. A missing hook or filter is made on `main` first, then `bun run sync-main`.
- One plugin, `bimbel`: RPC methods start with `bimbel`, migrations with `bimbel_`, tables with `bimbel_`. Routes stay thin; SQL and rules in `server.ts` (split by domain: `students.ts`, `teachers.ts`, `schedule.ts`, `billing.ts`, `cash.ts`, `attendance.ts`, `audit.ts` under the plugin, called from `plugin.ts`). Migrations are append only: 0001–0003 are in released versions.
- Code from another `usecase/*` branch is copied with its tests and adapted (`git show origin/usecase/<name>:<path>`), never imported.
- Access is resolved in the Durable Object from the user id on every call (`actorOf`), never from the browser's session hint.
- Every write method in `write(...)`; no `await` between a check and the write that depends on it.
- Per slice: `bun run check` and `bun run test`, plus the slice's browser check on desktop and 360 px with the local dev account (`admin` / `Password123!@#`; branch admin and teacher accounts from `bun run seed`). Never reset `.wrangler/state` unless the user asks.
- The reference app's code is read for behaviour only; nothing is copied.
- At the end of each session, rewrite `docs/bimbel/HANDOFF.md` in the same commit as the work.

## Phases

### 0. Project setup

- [x] `bun run init-project bimbel` (class alias `BimbelDb`); `src/project/config.ts`: `appName`, `areas: 'combined'`, `disabled: ['notes']`, `roleLabels` (`admin` → "Admin Pusat", `member` → "Staf").
- [x] Plugin skeleton `src/features/bimbel/` with `plugin.ts`, `settings.ts`, `contract.ts`, `client.ts`, migration `bimbel_0001_core` (all tables of SPEC §3 at once: the schema is known).
- [x] `actorOf(sql, userId)` → `{ role: 'pusat' | 'cabang' | 'guru' | null, branchId, teacherId }`, the `session` hook, and `visible(user)` on every sidebar entry.
- [x] `AGENTS.project.md` (domain terms, rules, reading order) and `HANDOFF.md`.
- [x] `bun run seed` (it drives the HTTP API, so it came after the routes; the data is made in `src/features/bimbel/seed.ts` and tested through the Worker): two branches, a branch admin each, eight teachers, about forty students, tariffs, a month of sessions; refuses to run twice.

Exit: an admin sees an empty Dashboard; a member without a link sees the "belum ditautkan" notice; `init-project --check` passes.

### 1. Branches and staff accounts

- [x] Settings page (central admin): branches list, create, edit, deactivate; code unique and immutable once a receipt uses it.
- [x] Branch admin accounts: create (username, initial password, branch) and move between branches; listed under the branch.
- [x] Branch picker in the top bar for the central admin (`?cabang=`), hidden for others.
- [x] Audit writer (`audit.ts`) used from here on; audit page with filters (action, branch, user, period).

Tests: TC-03; a branch admin cannot read another branch's admin list; deactivated branch refuses new students.

### 2. Students

- [x] Data table: search by name, filter by level, grade, status, teacher (none / any); archived tab.
- [x] Registration sheet with fee, discount, the derived level, and the cash entry and current bill (bills table comes from phase 0; the bill is only created when a tariff matches).
- [x] Edit, status changes with the teacher rules of SPEC §4.2, archive and restore.
- [x] Yearly promotion dialog: the admin picks the students (nothing selected at the start), then confirms; a student moves once per school year.
- [x] Paste import.

Tests: TC-04, TC-05, branch isolation, promotion only for the picked students and once per student per school year, grade change drops an unqualified teacher.

### 3. Teachers and assignment

- [x] Teachers table with levels, branches, students/quota bar; detail sheet with assigned students.
- [x] Create, edit, deactivate; `Buat akun` and reset password for the linked account.
- [x] Assign, unassign, batch assign; automatic assignment with preview then apply.
- [x] Paste import.
- [x] Teacher's "Siswa saya" page.

Tests: TC-06, TC-07, other-branch teacher refused, batch never exceeds the quota, auto-assign order and re-check.

### 4. Schedule

- [x] Lesson days setting (`bimbel.weekdays`, central admin); refuse turning off a day that still has sessions.
- [x] Grid of the lesson days per branch, teacher filter; create, move, delete sessions; conflict message names the other branch.
- [x] Teacher's "Jadwal saya", today first, across branches.

Tests: TC-08, student overlap, touching sessions allowed, student of another branch refused, a day that is not a lesson day refused, turning off a busy day refused.

### 5. Tariffs and SPP

- [x] Tariff matrix (central admin) with `valid_from`; dashboard warning for levels without a tariff.
- [x] Bills page: month picker, status filter, generate dialog (`created / existing / noTariff`), cancel with reason.
- [x] Pay sheet (one or several months, each in full or as an installment), one receipt and one cash entry per payment, `paid` and status kept in the same write.
- [x] Printable receipt (A5 and 80 mm, installment number and what is left); public `/k/:token`; `Kirim WA` and reminder texts; `sent_at`.
- [x] Payment detail sheet: every receipt of a bill.
- [x] Void receipt (central admin).
- [x] Overdue tab.
- [x] Automatic billing settings (on/off, day 1–28); `alarm` hook on that day; rescheduling when the setting is saved; catch-up after a missed run.

Tests: TC-09, TC-10, TC-11, installments up to `lunas`, overpayment and 0 refused with nothing written, cancelling a bill with installments refused, counter uniqueness across months and branches, voiding an installment recomputes `paid` and status and the cash totals, public page hides ids and shows voided state, alarm generates once.

### 6. Cash book and reports

- [x] Entries list with month and type filters; create, edit and void manual entries within the rules of SPEC §7.
- [x] Monthly profit and loss per branch; all branches side by side for the central admin; CSV export of the month.

Tests: TC-12, TC-13, a teacher gets 403 (TC-15), automatic entries cannot be edited directly.

### 7. Attendance by QR

- [x] Token functions (HMAC window, six-digit code, constant-time compare) with unit tests for window edges.
- [x] Kiosk device pairing (SPEC §8.4): tables `kiosks` and `kiosk_pairings` (rowless) in the migration; public page `/kiosk` and public routes `GET /api/kiosk/state`, `POST /api/kiosk/pair` (`access = 'public'`; the Worker owns the `bimbel_kiosk` cookie and passes only its hash); RPC `bimbelKioskPair`, `bimbelKioskState` (in `write`), `bimbelKioskLookup`, `bimbelKioskApprove`, `bimbelKioskRevoke`, `bimbelKioskList`.
- [x] Kiosk screen states (new, pending code with countdown, paired QR, branch inactive; full screen, QR via a lazily loaded generator, countdown, today's counts); `Ganti rahasia QR`.
- [x] Admin tab Perangkat kiosk under Presensi guru: list with last seen, `Pasangkan perangkat` dialog (code, name, branch for the central admin, preview of the browser from the request), `Cabut`; audit rows.
- [x] Scan page for teachers: camera with `jsQR` (lazy, pinned), code fallback, result screen; `?b=&t=` deep link from the phone camera.
- [x] Manual entry and correction by the branch admin.
- [x] Summaries: today, 7 days, month; teacher's own history and totals.

Tests: TC-14, TC-16, the scan state machine (check-in, too soon, check-out, complete, manual leave), teacher of another branch refused, previous window accepted. Starter-wide: the public kiosk routes sit under `access = 'public'`, `bimbelKioskState` and `bimbelKioskPair` are wrapped in `write(...)`.

### 8. Dashboards and the teacher's phone layout

- [x] Central dashboard: per-branch cards (active students, teachers, slot use, income this month, overdue, attendance today) and a six-month income/expense chart (plain SVG, no chart library).
- [x] Branch dashboard: students without a teacher, teachers with free slots, today's sessions and attendance, this month's bills.
- [x] Teacher layout: bottom navigation on phones (Beranda, Jadwal, Siswa, Absen) through the `layout` slot.

### 9. Release acceptance

- [x] All of SPEC §10 green; manual pass of every page on desktop and 360 px with the three roles.
- [x] Backup and restore of a seeded database; the alarm after restore does not generate twice.
- [x] First release tag `bimbel/v0.1.0`, on the user's request (2026-11-25). Deploying needs separate authorization.

Tests: TC-01, TC-02 (the starter's); the "Plus" list of SPEC §10.

### A. Programs, enrollments and invoices

Changes the plugin `src/features/bimbel/`. SPEC §4.1–4.3, 4.6, 6.1–6.8, 6.17–6.19, 7. Ships as one release: the old and the new billing never run side by side, so steps 1–8 are committed on the branch without a tag.

- [x] 0. The user approves SPEC and answers open questions 1–4 (2026-12-23: SPEC §9, decisions 12–15).
- [x] 1. Prototype of the changed screens (Program, enroll and register, invoice list, pay sheet, receipt with several lines, `Terapkan harga baru`) in `docs/bimbel/prototypes/`; the user approved it on 2026-12-23. Skill `websiap-prototype`.
- [x] 2. Migration `bimbel_0004_programs`: new tables, copy, `cash` rebuild (SPEC §6.18), with the old-data test. Reuse: the test pattern of absensi `attendance-migration.test.ts` (`applyMigrations` up to a name, old rows, the rest, compare, `foreign_key_check`); the table rebuild of school-payment `schoolpay_0005_scholarship_once`. The columns that phases B and C need nullable (`number`, `token`) and the full `plan_type` and `status` checks are in from the start, so later phases only add columns and tables.
- [x] 3. `periods.ts`, pure functions with unit tests: keys, due dates, clamping, proration, instalment split. No import from the server, so the browser previews the same schedule.
- [x] 4. `programs.ts` (replaces `tariffs.ts`): programs, fee items, price lists, locks; page `Program`.
- [x] 5. `enrollments.ts`: enroll, stop, finish, price copy, `Terapkan harga baru` (moved here from step 4: enrolling issues invoices). `invoices.ts` (replaces the bill part of `billing.ts`): issue, void, overdue; Reuse: school-payment `invoices.ts` (lines, preview then generate) and `counter.ts` (`nextNumber`) for the invoice number; the receipt counter stays as it is.
- [x] 6. `payments.ts`: one payment over several invoices, allocations per line, cash entries per category, void, receipt views. Reuse: school-payment `cashier.ts` (`openLines`, `check` then record in one write, `voidTransaction`, `publicReceipt`).
- [x] 7. The callers: registration with `payNow`, status changes, promotion, import with a program, dashboards, branch code lock, cash filters, `seed.ts` (it posts to the old routes), and the settings form without `registrationFee`. `autobilling.ts` calls `invoices.ts`, its schedule unchanged (moved here from step 5). Then `tariffs.ts` and `billing.ts` go. The pages that called the old routes switch in the same commit: SPP becomes `Tagihan` (list, arrears, report per program), pay sheet, receipt and `/k/:token`, registration and import (moved here from step 8).
- [x] 8. Pages: `Kartu siswa`, enrolling and ending a program from the student, `Terapkan harga baru` and the offer after the promotion (moved here from step 7), the menu label. Phone check at 360 px with the three roles.
- [x] 9. Row counts (TC-28), the backup round trip of `acceptance.test.ts` with the new tables, and the browser check of an upgraded v0.2.1 database made by its own `seed`.

Exit: a v0.2.1 database starts on the new version with the same arrears, cash report and working receipt links; a student enrolled in a program with a registration fee, a monthly fee and an instalment plan gets the right invoices, pays several with one receipt, and running the month twice adds nothing.

Tests: TC-09, TC-10, TC-11 (rewritten for invoices), TC-17 to TC-28, TC-42. TC-03, TC-13 and TC-15 are extended to the new routes.

### B. Discounts, leave, balance and transfer verification

SPEC §6.9–6.13, 6.17.

- [x] 0. The user reviewed the prototype and answered SPEC §11, questions 12–15 (2026-12-24: SPEC §9, decisions 19–22).
  - [x] Open questions 5–7 answered (2026-12-24: SPEC §9, decisions 16–18).
  - [x] Prototype of the new screens in `docs/bimbel/prototypes/`, start at `fase-b.html`: every flow of TC-29 to TC-36, per role, at desktop width and 360 px.
  - [x] The user approved it (2026-12-24).
- [x] 1. Migration `bimbel_0005_balance`: new tables, added columns, a leave for each `cuti` student; drops the old `tariffs`, `bills` and `receipts`. Old-data test from both v0.2.1 and phase A.
- [x] 2. Discounts: the list (tab `Diskon` of `Program`, central admin) and attaching them to enrollment fees, on the card and while enrolling, with the preview from `periods.ts`. Look first at school-payment `scholarships.ts` (value copied, valid months).
- [x] 3. Leave: `cuti` and `aktif` open and close it, pause of one program, the generator skips by date, the first day back and what it issues at once.
- [x] 4. `balance.ts`: ledger, use on invoices, undo, credit notes, refund and its cancelling, the refusals between them and in `voidReceipt` (SPEC §6.11), `Uang diterima` in the pay sheet. Reuse: school-payment `savings.ts` (`balanceOf`, a void refused when the balance would go below 0).
- [x] 5. The dialog `Transfer & denda` (`PUT /api/bimbel/payment-rules`), waiting payments, the page `/app/transfer` with `Verifikasi` and `Tolak`, the mark `Transfer menunggu`, the notice on Beranda. Reuse: school-payment `portal.ts` (request states, lines checked again on approval), without its parent login and uploads.
- [x] 6. Transfer requests with the unique code, `Kirim tagihan`, `Cari transfer`. Reuse: shopkit `payment.ts` (`pickUniqueCode(taken, max, random)` and its cases in `payments.test.ts`) and the idea of donations `checkout.ts` (`allocateCode`, table `donations_unique_allocations`: the exact amount is reserved until released).
- [x] 7. Late fee: setting with its start date, daily alarm time inside the one `alarm` hook, none while a transfer waits, waive.
- [x] 8. Reports: ageing, waiting transfers, balances, credited amounts per program; `seed.ts` with a discount, a leave and a balance. Phone check.

Exit: a wrong invoice is corrected with a credit note and leaves the overdue list; money left over pays the next invoice; with verification on, an amount read from the bank statement finds its student; with everything at its default, daily work is the same as in phase A.

Tests: TC-29 to TC-36.

### C. Student attendance, session packages and visits

SPEC §6.14–6.16, 6.17.

- [x] 0. The user answered open questions 8–9 (decisions 23 and 24), reviewed the prototype (`prototypes/fase-c.html`) and answered questions 16–19 (2026-12-24: SPEC §9, decisions 25–28).
- [x] 1. Migration `bimbel_0006_student_attendance` (attendance with what covers each lesson, lots, `sessions` on package lines and credit notes; tested on v0.4.0 data and on an empty database), named apart from the teachers' `bimbel_attendance`.
- [x] 2. `student-attendance.ts` and its page `/app/kehadiran`: the day's list from the schedule, extra lessons, teacher and branch admin access.
- [x] 3. `packages.ts` (`recount`, the one place that writes lots, uses and debt) and `refills.ts`; `credit`: lots on settlement, use by expiry, session debt and what pays it, top-up, expiry moved by leave, the first package paid at registration (decision 28).
- [x] 4. Voiding a used package's payment, with its warning (decision 27); credit notes that cancel unused sessions; the debt of an enrollment that ends (decision 25).
- [x] 5. `usage`: the run bills everything unbilled up to the closed month, supplementary keys, locked attendance.
- [x] 6. Remaining sessions on `Kartu siswa`, in the attendance list and as a report; seed data for both plan types. Phone check for teachers.

Exit: a teacher records a lesson on a phone; a package counts down, expires and is topped up; visits entered late are billed exactly once.

Tests: TC-37 to TC-41, TC-43.

### Last. Release

- [x] Phase A: `bimbel/v0.3.0` (2026-12-23).
- [x] Phase B: `bimbel/v0.4.0` (2026-12-24).
- [x] Phase C: `bimbel/v0.5.0` (2026-12-24). The release notes of phase A say: make a backup first, no way back to v0.2.1, prices no longer change by themselves, one receipt per payment, and the limit of about 5,000 old bills on the Free Plan (SPEC §6.18, 6.19).

### Later

Moving a student to another branch; photos of transfer proofs (R2); a portal for parents; revenue spread over months. SPEC §11 has the reasons.

## Progress log

- 2026-11-24: reference studied; SPEC, PLAN, interactive spec and prototypes drafted.
- 2026-11-24: user decisions: username sign-in for everyone, SPP installments allowed, lesson days configurable, other defaults kept (SPEC §9); automatic billing on/off with a chosen day. Documents and prototypes updated.
- 2026-11-24: kiosk device changed from a logged-in branch admin to pairing by code (SPEC §8.4, decision 5): new tables `kiosks` and `kiosk_pairings`, phase 7 steps, TC-16. Kiosk prototype and the Presensi guru tab Perangkat kiosk follow it.
- 2026-11-24: phase 0 done: `init-project bimbel`, config (home and notes off, combined areas), plugin with migration `bimbel_0001_core`, `actorOf`/`meOf`, `GET /api/bimbel/me`, the `session` hook, and a role-aware Beranda. `bimbel_audit.user_id` has no foreign key: an `ON DELETE SET NULL` would update an append-only table. Seed script postponed (it needs the create APIs).
- 2026-11-24: phase 1 done: branches (create, edit, deactivate, code locked once a receipt carries it), branch admin accounts (create, move), branch picker in the top bar (`?cabang=`, remembered for the session), audit writer and the audit page with filters. Usernames cannot contain dots (starter rule: `a-z 0-9 _ -`).
- 2026-11-24: phase 2 done: students (list with filters and the archive tab, registration with the fee entry and this month's bill, edit, status rules, archive and restore, yearly promotion once per branch and school year, paste import, `GET /api/bimbel/defaults`). Archiving keeps the teacher; restoring re-checks the quota and drops the teacher with a notice when it no longer holds. List facet values must be lowercase (starter list reader). The teacher filter offers none/any until phase 3 adds teachers.
- 2026-11-25: phase 3 done: teachers (list, detail sheet with quota bar, create/edit/deactivate, account and password reset, paste import), assignment (single, batch up to the quota, automatic with preview then apply that re-checks each pair), and Siswa saya for teachers. Dropping a level or branch a teacher still has students or sessions for is refused. A branch admin cannot change a shared teacher's branches.
- 2026-11-25: phase 4 done: weekly schedule (grid per branch with teacher filter, create/move/delete, conflict message naming the other branch, student overlap, lesson days) and Jadwal saya for teachers. Settings that need a check against other data (`bimbel.weekdays`, `autoBilling`, `billingDay`) are `hidden`, so the starter's settings API refuses them (422) and the plugin's own endpoints write them: no change on `main` was needed.
- 2026-11-25: phase 5 done: tariff matrix (rows a bill uses are locked; dashboard warning waits for phase 8), idempotent bills, cancel, pay sheet (several months, installments), receipts (printable A5/80 mm, public `/k/:token`, `Kirim WA`, void), overdue, automatic billing (alarm on the chosen day at 00:10, rescheduled on save, armed by the first bimbel write; migration `bimbel_0002_billing_runs` remembers which months were generated for all branches). Automatic billing and its day are `hidden` settings written only by `PUT /api/bimbel/billing`.
- 2026-11-25: phase 6 done: cash book (month and type filters, manual entries edited or voided by a branch admin in the current month and by the central admin any time, automatic entries only through their source), monthly profit and loss per branch and side by side for the central admin, CSV export (formula cells defused). A voided entry stays listed, struck through, out of totals.
- 2026-11-25: phase 7 done: token functions (HMAC window, six-digit code, constant-time compare) with window-edge tests; kiosk pairing by code (`/kiosk`, public `GET /api/kiosk/state` and `POST /api/kiosk/pair`, cookie `bimbel_kiosk`, tables from migration 0001; paired state also returns `branchId` for the QR address); admin tab Perangkat kiosk (pair, list, revoke, `Ganti rahasia QR`); scan page with `jsqr` (lazy) and code fallback; manual entries; today, 7-day and month summaries; teacher history. `qrcode-generator@2.0.4` and `jsqr@1.4.0` are pinned and loaded only in the browser, on demand.
- 2026-11-25: phase 8 done: central dashboard (a card per branch with students, teachers, slot use, income, overdue and attendance today, a six-month income/expense chart in plain SVG, missing-tariff warning), branch dashboard, teacher's own day. The teacher's bottom navigation (Beranda, Jadwal, Siswa, Absen) is drawn from the `header` slot into the page body on phones instead of the `layout` slot: a `layout` replaces the sidebar for every role, which would mean rebuilding the starter's layout for the admins.
- 2026-11-25: `bun run seed` done (`scripts/seed.ts`, data in `src/features/bimbel/seed.ts`): 2 branches and their admins, 4 tariffs, 8 teachers (two with accounts), 40 students, auto-assignment, a weekly schedule, bills for three months with full and partial payments, cash entries, two weeks of attendance. Refuses to run when a branch exists; the test runs it in workerd.
- 2026-11-25: phase 9 done except the tag: `src/features/bimbel/acceptance.test.ts` covers TC-03, the teacher's session, 401 without a session, and the backup round trip of a seeded database into a second object (every bimbel table equal, pending kiosk requests absent, billing runs restored so the alarm after the restore generates nothing). A Playwright sweep of every page for the central admin, a branch admin and a teacher at 1280 and 360 px found no page errors, no 5xx, and (after narrowing the branch picker on phones) no horizontal overflow. `bun run build`: Worker bundle 469 kB; `jsqr` and `qrcode-generator` are separate browser chunks loaded on demand. 481+ tests. `origin/main` had nothing new to merge.
- 2026-11-25 (user): the yearly promotion must let the admin pick the students first, not move everyone. Changed: SPEC 4.3; migration `bimbel_0003_student_promotions` (who moved up in a school year); `GET /api/bimbel/students/promotion` lists the candidates with what would happen to each, `POST` takes `{ studentIds }` and skips (and names) those who no longer qualify; `promotions` keeps running totals. This replaces "once per branch and school year" by "once per student and school year", so students left out can be promoted in a later run. The dialog starts with nothing selected; prototype and tests follow.
- 2026-11-25 (user): Back with a dialog open left the page instead of closing the dialog (the starter's dialogs open from React state). Fixed in the project, not on `main`: `app/dialog-back.ts`, installed by the client's `start` hook, keeps one extra history entry while a dialog is open and closes the topmost dialog when Back removes it; drawers kept in the address (`?view=`) already close with Back and are left alone. It covers the starter's own dialogs too. A fix inside the starter's `Dialog` on `main` would serve every project, but is not needed here. Checked in Chromium: sheet, confirm over a sheet, Escape and cancel leave no stuck entry, and a dialog that navigates away (pay → receipt) keeps Back working.
- 2026-11-25 (user): the bottom navigation on phones now serves the admins too: `app/BottomNav.tsx` (was `TeacherNav`). Central admin and branch admin: Beranda, Siswa, SPP, Presensi and a `Lainnya` button that opens a bottom sheet listing the rest (Guru, Jadwal, Kas; the central admin also Cabang, Log audit, Pengguna, Pengaturan, Backup) plus Profil saya and Keluar. The teacher keeps their four. Found while testing: taking the dialog's extra history entry off at once cancelled the navigation a link in the sheet had just started; `dialog-back.ts` now waits 250 ms and checks the entry is still current. Chromium at 360 px: bar, menu, link, Back and the /admin pages; all pages clean.
- 2026-11-25 (user): the phone's `Lainnya` menu is a drawer instead of a bottom sheet: `app/Drawer.tsx` (shadcn-style wrapper on `vaul@1.1.2`, pinned): grab handle, drag down or tap outside to close, Escape and the Back hook work as with any dialog. Chromium at 360 px: drag, tap outside, link (closes and navigates), Back, Escape, and an /admin link.
- 2026-11-25 (user): `main` got the phone bottom bar (`mobileNav`, a `Drawer` component on `vaul`, a fixed top bar). Merged it and dropped the project's own copy: `app/BottomNav.tsx` and `app/Drawer.tsx` are gone, `src/project/config.ts` sets `mobileNav.primary` (teacher's four first, then the admins' four; a user sees only the ones their role shows), and the `header` slot is just the branch picker again. Gains over the project's version: the "Bantuan" links, the theme switch, the account block and a sticky top bar. The project's `vaul` pin was replaced by main's `^1.1.2`. Chromium at 360 px: admin bar (Beranda, Siswa, SPP, Presensi guru, Lainnya), teacher bar (Beranda, Jadwal saya, Siswa saya, Absen, Lainnya), drawer, link, Back and Escape; no overflow, no page errors. 492 tests.
- 2026-11-25 (user: "rilis"): released `bimbel/v0.1.0`. Remote had no `bimbel/*` tag and no GitHub Release; pushed `usecase/bimbel`, tagged the pushed commit `103b4ea` (lightweight), pushed only the tag, checked it with `git ls-remote`. No GitHub Release, no deployment.
- 2026-12-01: released `bimbel/v0.2.0` (`d4ddfa8`): the starter's changes merged, no change to the bimbel plugin.
- 2026-12-13: released `bimbel/v0.2.1` (`a20c9a1`): `src/project/installer.json` with the title and description for the public installer catalog, and starter merges.
- 2026-12-23 (user): new payment design ("Spec Pembayaran Bimbel") and three decisions (SPEC §9, 9–11). SPEC §4 and §6 rewritten around programs, enrollments and invoices, with the upgrade mapping, the seven gaps of the design settled, TC-17 to TC-41 and the open questions; phases A–C added here. Documents only. A throwaway draft of the phase A migration ran in workerd on made-up v0.2.1 data and kept every total (SPEC §6.18).
- 2026-12-23 (user): SPEC approved, with the recommendations on open questions 1–4 (decisions 12–15). Phase A starts with the prototype.
- 2026-12-23: phase A prototype built: `app-program`, `app-harga`, `app-kartu` new, `app-tagihan` replaces `app-spp`, registration, promotion, receipt and settings changed. It showed a gap: a new price applied "from month X" would also have hit earlier months billed late. SPEC §3, §6.2 and TC-20 now keep both prices. The user decided that the DP is paid at registration with the one-time fees (decision 12).
- 2026-12-23 (user): prototype approved. Step 2 done: migration `bimbel_0004_programs` and `migrations.test.ts` (old data of every kind, the time zone edge, an empty database; six deliberate breaks of the SQL were each caught). The plugin now comes after `settings`, whose table the migration reads. The `cash` source `spp` became `pembayaran` in the old payment code too, because the rebuilt table refuses `spp`. Checked in Chromium at 1280 and 360 px with the three roles.
- 2026-12-23 (user): steps 3 to 8 may run in order, one local commit each. Step 3 done: `periods.ts` and `periods.test.ts` (keys, due dates, clamping, proration, instalments, the price from a month, the first months of an enrollment, spreading the discount, grouping by due date).
- 2026-12-23: step 4 done: programs, fee items and prices with their locks, the page `/app/program`, the setting `bimbel.rounding`, a partial index for fees without a price in 0004. `tariffs.ts` goes when its callers are switched (step 7).
- 2026-12-23: step 5 done: enrolling, ending, `Terapkan harga baru` (`enrollments.ts`), issuing, voiding, overdue and the report per program (`invoices.ts`), with their routes and TC-09, TC-20 to TC-23, TC-26, TC-27 and TC-19 without `payNow`. Nothing in the pages calls them yet.
- 2026-12-23: steps 6 and 7 done in one commit: paying several invoices with one receipt, voiding, `/k/:token` with lines, registration with `payNow`, status, promotion, import, dashboards, alarm, branch code lock and seed on the new tables; `tariffs.ts`, `billing.ts` and their routes removed. The pages that called them switched too. `preview.ts` shows in the registration form what the server will issue; a test compares the two.
- 2026-12-23: step 8 done: `Kartu siswa` at `/app/siswa/:id`, enrolling and ending a program there, `Siswa keluar` with `Hapus sisa cicilan`, `Terapkan harga baru` at `/app/program/harga` and its offer after the promotion, the menu entry `Tagihan`. Different from the prototype: the programs of a student are on the card, not in the edit sheet. Checked in Chromium on a separate copy with seeded data: every page at 1280 and 360 px as central admin, at 360 px as branch admin and teacher, and the flows register, second program, part payment, end, leave, void invoice and receipt, generate, promotion, new price and import at 360 px. Two layout faults on the phone fixed (dashboard cards wider than the screen, amounts broken over two lines).
- 2026-12-23 (user): the review of steps 3 to 8 found that a student enrolled again in the same program is billed twice for the month and the one-time fees. Confirmed with a test. The enroll form now warns and names each line (SPEC §6.2, TC-42); saving stays possible. Checked in Chromium at 1280 and 360 px on the separate copy. The user also allowed step 9.
- 2026-12-23: step 9 done, phase A complete. `rows.test.ts` proves TC-28 on 100 students with a year of invoices: per student 26 rows read and 11 written in a first run, 8 and 0 in a repeated run; 46 and 16 for a payment; 8 per invoice for the overdue list, which uses the partial index. The SPEC had said 1 per invoice, counting only the index; the table in §6.19 now has the measured numbers. The backup test voids a receipt and an invoice first and checks that every new table holds rows, that links hold and that kept totals agree after the restore. A v0.2.1 database made by its own `seed` (40 students, 64 receipts), with a voided receipt, a cancelled bill, a student who left, one on leave and one archived, was upgraded in a copy: arrears, cash reports of three months per branch, students, the billing schedule and all 64 receipts with their public links were the same before and after; running December again created nothing. Pages checked at 1280 and 360 px, and paying three old bills with one receipt and enrolling the student who had left. Migration 0004 needed no change. The label on the program card now says `siswa terdaftar`: it counts students on leave too.
- 2026-12-23 (user: "oke setuju. lanjutkan itu"): phase A released as `bimbel/v0.3.0`, on the commit that adds this line: the catalog description names programs, instalments and receipts. Tag only: no GitHub Release and no deployment. The catalog follows the latest package, so it offers v0.3.0 once the Release workflow has uploaded it.
- 2026-12-24 (user): phase B approved. Questions 5–7 answered (decisions 16–18): both admins verify transfers, credit notes, refunds and voiding a receipt only the central admin; late fee built but off, no blocking of access; a leave does not prolong a program. Questions 10 and 11 follow the recommendation unless the user objects.
- 2026-12-24: phase B prototype built (step 0): `app-transfer` and the walkthrough `fase-b` new, `assets/billing.js` shared by the money pages, student card, invoices, program, settings, receipt and dashboard extended; the prototype has its own date that can be moved on, running the nightly bills and late fees. Every flow of TC-29 to TC-36 was clicked through in Chromium at 1280 and 360 px. Building it settled what SPEC §6.9–6.13 left open: refusals between credit notes, balance uses and voided receipts, cancelling a wrong refund, the first day back from a leave, no late fee while a transfer waits, ageing from day 1. Four of them wait for the user's word (SPEC §11, 12–15). No code, no migration.
- 2026-12-24 (user): prototype of phase B approved with the recommendations on questions 12–15 (decisions 19–22). Steps 1 to 4 may run in order, one local commit each; then a review of the migration and the money rules.
- 2026-12-24: phase B step 1 done: migration `bimbel_0005_balance`. Nothing in `src/` read the tables of v0.2.1 any more (only migration 0004 and its test). `migrations.test.ts` upgrades data of v0.2.1 and of v0.3.0 and compares every row and what each student was invoiced, paid and owes. The upgrade also ran on copies of three seeded databases (v0.2.1, v0.3.0 made from it, and a fresh v0.3.0): totals per student, arrears, cash, receipts and all 210 public links were the same. Different from SPEC as approved: the leave of a student who was on leave starts after the last billed period, not always on the first of this month; otherwise `Buat tagihan` for a past month would bill months v0.3.0 left out (SPEC §6.10). Good to know: `payments` and `allocations` now refer to tables made after them. The backup file still loads with `sqlite3` (foreign keys off, README); a loader that keeps them on must create all tables before the rows.
- 2026-12-24: phase B step 2 done: discounts (`discounts.ts`, `app/Discounts.tsx`, tab `Diskon`, `Beri diskon` on the card, a choice per fee while enrolling). `periods.ts` works out the discount of a period, so the previews and the run agree (tested against each other). Added to SPEC §6.9: refused on one-time fees and on an ended enrollment, and hidden until one is defined, so daily work stays as in v0.3.0. Browser: list, form, card and enrolling at 1280 and 360 px as central and branch admin.
- 2026-12-24: phase B step 3 done: leave (`pauses.ts`, `app/Pauses.tsx`). The run looks at the dates of the leave, no longer at the student's status; `onLeave` in `periods.ts` is the same question for the previews. Added to SPEC §6.10: the first month of a program begins on its start date, a planned leave can be cancelled, a leave of the whole student takes it along. A test of the migration showed that the sentence "a past month again bills them nothing" was too strong; it now says what happens to months before the leave. Browser: both dialogs, card and list at 1280 and 360 px as central and branch admin.
- 2026-12-24: phase B step 4 done: balance, credit notes, refunds. `allocations.ts` is now the one place that puts money on invoice lines and takes it off, for payments and for the balance; `balance.ts` holds the ledger, credit notes and refunds. `moneyProblems` in `test-support.ts` checks the whole database: per line and invoice total = paid + owed + credited, no ledger below 0 at any row, and cash = paid + balances. `balance.test.ts` calls it after every write, and also after each of 300 mixed operations in a fixed random order, where a refused one must change nothing. A backup from a copy with rows in every table used so far loads with `sqlite3` 3.46 without a broken link. The public receipts of a v0.3.0 database (80, of which 43 part payments) read the same before and after the change. Settled while building: `payNow` pays before the balance is used; a receipt keeps the credit notes of its own moment. Browser: every dialog at 1280 and 360 px as central admin, the card and the pay sheet as branch admin.
- 2026-12-24: phase B step 5 done: transfer verification (`transfers.ts`, `rules.ts`, `app/Transfer.tsx`, `app/PaymentRules.tsx`). A payment is written by `settle` in `payments.ts`, at once or on `Verifikasi`; a waiting one keeps its amounts in `plan` and nothing else. The money check also asserts that a waiting or rejected payment moved nothing, and the random order now has 400 steps with waiting, verified and rejected transfers. Added to SPEC §6.12: a transfer at registration waits too, and the balance is not used on its invoices meanwhile. Browser: the rules, the pay sheet, the card, the page, rejecting and verifying at 1280 and 360 px as central and branch admin; the menu shows `Transfer` right after saving, without a reload.
- 2026-12-24: phase B step 6 done: transfer requests with the unique code (`requests.ts`, `app/SendBill.tsx`, `Cari transfer` and `Tagihan terkirim` in `app/Transfer.tsx`). Copied from shopkit: `pickUniqueCode` and its cases. `cancelRequests` in `allocations.ts` runs after every change of what an invoice owes; the money check asserts that no open request asks for another sum than its invoices, and counts the rupiah of codes as income, never more than the code. The random order has 500 steps, with bills sent, found, received at once or left waiting. Added to SPEC §6.12: a waiting transfer keeps its amount when its request is cancelled; the reminder names the account when codes are off. Browser: sending, sending again, a miss, a hit, `Catat dulu`, rejecting, receiving and the receipt at 1280 and 360 px as central and branch admin.
- 2026-12-24: phase B step 7 done: late fee (`latefees.ts`, options in `rules.ts` and `app/PaymentRules.tsx`, `Hapus denda` and the links between the two invoices in the drawer). The next billing run is now kept beside the one alarm (`autobilling.ts`), so the two jobs do not move each other; an alarm set by v0.3.0 still counts as the billing run. The random order has 600 steps, with late fees issued, paid, waived and voided. Rows measured on 1,000 students (SPEC §6.19): a night with 300 fees reads 6,905 and writes 3,601. Browser: the real alarm issued 15 fees on a copy; options, both drawers, waiving and the card at 1280 and 360 px as central and branch admin.
- 2026-12-24: phase B step 8 done: reports (`ageing.ts`, `listBalances` in `balance.ts`, `app/Reports.tsx`; the tab `Per program` became `Laporan`). Ageing is worked out in the browser from the rows of `Tunggakan`. The seed has a discount (four students), two balances and two leaves, and the backup check covers the transfer requests. `Saldo siswa` reads 6,002 rows for 1,000 students. Browser: the reports with their sums, and every admin page on freshly seeded data at default settings (no `Transfer` in the menu), at 1280 and 360 px as central and branch admin.
- 2026-12-24: phase B steps 5 to 8 reviewed and accepted by the orchestrator. The user was told twice that months before a leave that were never billed can still be billed with `Buat tagihan` and did not object, so that stays (SPEC §6.10). Catalog description rewritten for the release `bimbel/v0.4.0`.
- 2026-12-24: phase B released as `bimbel/v0.4.0` (commit `00eb2a10c1`; CI and the Release workflow passed). Phase C step 0: decisions 23 and 24 in SPEC with the rules of the session debt, open questions 16 to 19, and the prototype (`fase-c.html`, `app-kehadiran.html`, `assets/attendance.js`), checked at 360 and 1280 px for the three roles. No app code yet.
- 2026-12-24 (user): prototype of phase C approved with the recommendations on questions 16–19 (decisions 25–28). Voiding the receipt of a used package is now allowed; the prototype was corrected. Which lesson uses which package is worked out anew after every change (SPEC §6.15), so it cannot depend on the order of entry.
- 2026-12-24: phase C step 1: migration `bimbel_0006_student_attendance`. The spec's sketch had a table of uses; instead each lesson keeps which lot covers it, or that it is owed, and a lot its free sessions.
- 2026-12-24: phase C step 2: student attendance (`student-attendance.ts`, page `Kehadiran siswa`), checked at 360 and 1280 px on a copy with v0.4.0 data. A tap does not use `request`, which reloads every list on the page after a write. The bottom bar of a phone has `Kehadiran siswa` in place of `Siswa saya` (teacher) and `Presensi guru` (admins); both are under `Lainnya`.
- 2026-12-24: phase C step 3: session packages (`packages.ts`, `refills.ts`, `app/Packages.tsx`). `recount` works an enrollment out anew after every change; money reaches it through `owedChanged` in `allocations.ts`, so no path can be forgotten. `moneyProblems()` checks lots, uses and debt too, and a random order of 400 steps (paying, voiding, balance, credit notes, leave, corrected lessons) found no disagreement. Added to SPEC: one required package per program, a run sells no package but a first one without a price, a refill names the package it shows, lots during a leave.
- 2026-12-24: phase C step 4: credit notes with `Sesi yang dibatalkan` (a note over all that is left of a package cancels every unused session, which closes the gap of step 3), the warning before a used package's money is undone, and `Selesaikan hutang` (`debtOffer`, `settleDebt` in `refills.ts`), also inside `Akhiri` in one write. Settling makes a package line of exactly the owed sessions: `Tagih` at the price per session, `Hapus` at 0. Tried at 360 and 1280 px.
- 2026-12-24: phase C step 5: fees per visit (`visits.ts`, `visitPeriod` in `periods.ts`). The lesson keeps the line that billed it, so `generateFor` reads the open visits instead of a calendar; `visitProblems` in `test-support.ts` checks after every write that a line asks for exactly the lessons it marked. Tried at 360 and 1280 px.
- 2026-12-24: phase C step 6: the report `Sisa sesi` (`sessionReport` in `packages.ts`), packages, visits and lessons on `Kartu siswa`, seed data for both plan types (which the backup test of `acceptance.test.ts` restores), and the rows of the visits run, the report and the card in SPEC §6.19. Phase C is built.
- 2026-12-24: phase C steps 4 to 6 reviewed and accepted by the orchestrator, and released as `bimbel/v0.5.0` (commit `d1804c9a5e`; CI and the Release workflow passed). The user did not object to the five choices in the report: a credit note over all that is left cancels every unused session, one fee that counts lessons per enrollment, a debt billed without the fee's discount, a fixed discount on visits once a month, and no visits billed on the return from a leave.
