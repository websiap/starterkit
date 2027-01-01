# Handoff: bimbel

## Where the work stands (2027-01-01)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`. Released: `bimbel/v0.1.0`, `v0.2.0`, `v0.2.1`, `v0.3.0` (phase A), `v0.4.0` (phase B), and **`bimbel/v0.5.0` (2026-12-24, phase C, commit `d1804c9a5e`)**. All phases of PLAN are done.
- **Release `0.5.1` is prepared locally (not tagged yet)** on top of starter `main` `6b4ecd1ac` (merged at `6594a40ea`), plus the local test fix commit:
  - `src/features/bimbel/upgrade.test.ts` verifies the upgrade from `bimbel/v0.5.0` across all 40 persistent tables (plus `mcp_grants`) and the 3 new starter migrations (`auth_0006_verified_emails`, `auth_0007_google_waiting`, `mcp_0004_token_names`).
  - `src/features/bimbel/seed.test.ts` handles month-end merging: `Reguler` SPP is due on day 31, so on the last day of a month the two past months and current month share one due date and merge into 40 invoices (56 total instead of 96+); the test checks `bimbel_invoice_lines > 120` and `bimbel_invoices > 55` on month-end (`> 60` otherwise).
  - `src/features/bimbel/students.test.ts` (`ends the programs of a student who leaves`) now uses `dueDay: 15` instead of `28` for the `Paket` instalment program so it does not collide with `billed()`'s recurring `SPP` (`dueDay: 31`) when clamped to `28 February` in non-leap years. The app behaviour on merged invoices (keeping the invoice open and naming it) matches SPEC §6.2–§6.4.
  - `src/project/release-notes.md` has section `## 0.5.1` for the installer catalog.
  - `src/project/installer.json` (`title`, `description`) was reviewed and left unchanged.
- Nothing is half-done.
- `bun run check`, `bun run init-project --check`, and `bun run test --maxWorkers=3` pass (113 test files, 1091 passed, 8 skipped). On a busy computer a test can pass its 5-second limit; run the two halves with `--maxWorkers=2 --shard=1/2` and `2/2`, or rerun one file alone before looking for a bug.
- The user says nobody uses bimbel in production yet, only tests. Migrations 0001 to 0006 are released and append only; ask before adding another.

## Next

Wait for the user to tag `bimbel/v0.5.1` (after confirming the release notes in `src/project/release-notes.md`). No further phase is planned; PLAN's **Later** holds what was put off. If a fix needs another column or table, ask first.

Settled: months before a leave that were never billed can still be billed with `Buat tagihan` (SPEC §6.10). The user was told twice and did not object.

Not done, each needs its own request: tagging/pushing `bimbel/v0.5.1`, a GitHub Release, publishing to the installer catalog, a deployment.

## What exists

- `src/features/bimbel/` is the only project plugin: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, `bimbel_0002_billing_runs`, `bimbel_0003_student_promotions`, `bimbel_0004_programs`: released, never edit; `bimbel_0005_balance`: phase B, final; `bimbel_0006_student_attendance`: phase C), `settings.ts`, `contract.ts` (types and parsers shared with the browser), `access.ts` (`actorOf`, `scopeBranch`), one server file per domain, `app/` (React pages), `routes/`, `seed.ts`, tests next to the code (including `upgrade.test.ts`).
- Money: `programs.ts` (fee items, prices), `periods.ts` (pure: what a fee asks for in a month, with its discount), `discounts.ts`, `pauses.ts` (leave), `enrollments.ts`, `invoices.ts` (issue, void, overdue, report), `allocations.ts` (the only place that puts money on invoice lines or takes it off), `payments.ts` (payment = receipt; `hold` writes a waiting transfer, `settle` makes a payment count), `transfers.ts` (waiting transfers: list, verify, reject), `requests.ts` (bills sent with a unique code, and finding their transfer), `rules.ts` (the options of the dialog `Transfer & denda`), `balance.ts` (ledger, credit notes, refunds, the report `Saldo siswa`), `ageing.ts` (pure: `Umur piutang` from the rows of `Tunggakan`), `latefees.ts` (one fee per late invoice), `autobilling.ts` (the one alarm for both: the next billing run is kept beside it as `bimbel:billingAt`), `preview.ts` (the browser's preview of an enrollment, same functions as the server), `wa.ts` (message texts), `line-money.ts` (what is paid and credited on a line, as SQL).
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, `mobileNav`, `roleLabels` (`Admin Pusat`, `Staf`). `src/project/installer.json`: catalog title and description. `src/project/release-notes.md`: installer catalog notes (`## 0.5.1`).
- The pieces to copy from other branches are named per step in PLAN; the old-to-new data mapping and the measured row counts are in SPEC §6.18 and §6.19.

## Good to know

- **After any change to money, use `moneyProblems()`** from `test-support.ts` in the test: it checks the whole database. Whoever issues invoices calls `applyBalance` after `issue`; whoever changes what an invoice owes calls `owedChanged` in `allocations.ts`, which cancels its transfer requests and recounts its session packages. Only `recount` in `packages.ts` writes `free`, `lot_id` and `owed`; call it after any change to a lesson, a lot or a leave. Only `issue` and `releaseVisits` write `billed_line_id`.
- The options of `Transfer & denda` are hidden settings, written only by `PUT /api/bimbel/payment-rules`. `loadMe` carries whether the menu shows `Transfer`; after a change that can alter it, call `useOutletContext<Workspace>().refresh()`.
- **Traps for phase A.** `bimbel_attendance` is the teachers' attendance and `bimbel_sessions` the weekly schedule. Fees without a price must stay reported, not billed. A voided invoice keeps its period unless the admin released it. An older Worker refuses a database with a newer migration, so an upgrade has no way back except a backup.
- **The first `bun run dev` applies 0004 to 0006 to the local `.wrangler/state`**, which still has the v0.2.1 data; there is no way back except a copy. For a browser check without touching local data, copy the project without `.git`, `.wrangler`, `.dev.vars` and `node_modules` to a temporary folder, link `node_modules`, start it on another port (5181), register `admin` and run `bun run seed -- --url http://localhost:5181`. For an upgrade check, do the same with `git archive bimbel/v0.2.1`, then give its `.wrangler` to a copy of the current code.
- The invoice page is at `/app/spp`, although the menu says `Tagihan`.
- To try the alarm on a copy: stop its server, set the time in nanoseconds both in `_cf_ALARM` of `metadata.sqlite` and in `_cf_METADATA` of the object's own file (`.wrangler/state/v3/do/`), and start again. In tests, `alarmAt` and `travel` in `test-support.ts` move the clock.
- The seeded data has no arrears on its first day: a due date that has passed becomes the issue date.
- Not checked: whether GitHub Releases or deployments exist for v0.2.x, and how many bills real installs have.
- Dev server: `bun run dev -- --port 5180`. New Tailwind classes in a new file need a restart; stop the server by its PID. Local demo data exists; do not reset `.wrangler/state`.
- Browser checks used Playwright (`playwright-core` from another project's `node_modules`, Chromium in `~/.cache/ms-playwright`).
- Prototypes: `python3 -m http.server -d docs/bimbel/prototypes 8080`, start at `fase-c.html` (phase C, step by step per role), `fase-b.html` or `index.html`. They are the project's own older kit: the menu is in `assets/shell.js`, the rules in `assets/data.js`, the money sheets and dialogs in `assets/billing.js`, the attendance list of teacher and admins in `assets/attendance.js`; the students' attendance is `S.db.lessons` (`attendance` is the teachers'); the storage key is `bimbel-proto-v5` (`data.js` and `kiosk.html`). They have their own date (from 24 November 2026), moved on in the bar at the top; doing so runs the nightly bills and late fees. Verification is on there, off in the app.
- The starter's sidebar entries cannot show a number, so the waiting transfers are counted on Beranda and on the page `Transfer`, not in the menu.
- Known, not ours: on `/admin/settings` at 360 px a starter select overflows by a few pixels.
