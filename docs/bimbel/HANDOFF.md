# Handoff: bimbel

## Where the work stands (2027-01-01)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`. Released: `bimbel/v0.1.0`, `v0.2.0`, `v0.2.1`, `v0.3.0` (phase A), `v0.4.0` (phase B), `bimbel/v0.5.0` (2026-12-24, phase C, commit `d1804c9a5e`), and `bimbel/v0.5.1` (2026-12-31, commit `75bbff3d9`, in the catalog). All phases of PLAN are done.
- **Prepared for `0.5.2` (local commits only, not pushed or tagged yet)**:
  - Merged starter `main` (`fix/starter-wording`, `fix/grok-build-name`, `feat/ui-forms`, `feat/ui-tables` — no new migrations since `bimbel/v0.5.1`).
  - Enabled the starter's `DataTable` `mobileCards` view on all five DataTables in `src/features/bimbel/app/` (`Students.tsx`, `Invoices.tsx`, `Cash.tsx` with a custom card putting category/note on top and `dark:text-emerald-400` / `dark:text-red-400` for amounts, `Teachers.tsx`, `Audit.tsx` with `wrap-anywhere` on `Detail`). Desktop (`>= 640 px`) stays unchanged.
  - Added `src/features/bimbel/mobile-cards.test.ts` checking `mobileCards` opt-in, role/branch-guarded `Cabang` columns, and plain-text headers.
  - Added `## 0.5.2` in `src/project/release-notes.md`.
- Plain `<Table>` views (`Attendance`, `Balance`, `Branches`, `Discounts`, `Reports`, `StudentCard`, `Transfer`, and the `Report` tab inside `Cash.tsx`) were not changed; at 360 px `Branches`, `Reports` (Tagihan), and `Cash` `Report` (`Per cabang`) overflow their scroll wrappers, and the category tables in `Cash.tsx` `Report` lack `overflow-x-auto` (causing page overflow when category names are long).
- The user says nobody uses bimbel in production yet, only tests. Migrations 0001 to 0006 are released and append only; ask before adding another.

## Next

Wait for the user to review and release `bimbel/v0.5.2` (push, tag, GitHub Release, catalog publish, and deploy each need their own explicit request). No further phase is planned; PLAN's **Later** holds what was put off. If a fix needs another column or table, ask first.

Settled: months before a leave that were never billed can still be billed with `Buat tagihan` (SPEC §6.10). The user was told twice and did not object.

## What exists

- `src/features/bimbel/` is the only project plugin: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, `bimbel_0002_billing_runs`, `bimbel_0003_student_promotions`, `bimbel_0004_programs`: released, never edit; `bimbel_0005_balance`: phase B, final; `bimbel_0006_student_attendance`: phase C), `settings.ts`, `contract.ts` (types and parsers shared with the browser), `access.ts` (`actorOf`, `scopeBranch`), one server file per domain, `app/` (React pages), `routes/`, `seed.ts`, tests next to the code (including `upgrade.test.ts` and `mobile-cards.test.ts`).
- Money: `programs.ts` (fee items, prices), `periods.ts` (pure: what a fee asks for in a month, with its discount), `discounts.ts`, `pauses.ts` (leave), `enrollments.ts`, `invoices.ts` (issue, void, overdue, report), `allocations.ts` (the only place that puts money on invoice lines or takes it off), `payments.ts` (payment = receipt; `hold` writes a waiting transfer, `settle` makes a payment count), `transfers.ts` (waiting transfers: list, verify, reject), `requests.ts` (bills sent with a unique code, and finding their transfer), `rules.ts` (the options of the dialog `Transfer & denda`), `balance.ts` (ledger, credit notes, refunds, the report `Saldo siswa`), `ageing.ts` (pure: `Umur piutang` from the rows of `Tunggakan`), `latefees.ts` (one fee per late invoice), `autobilling.ts` (the one alarm for both: the next billing run is kept beside it as `bimbel:billingAt`), `preview.ts` (the browser's preview of an enrollment, same functions as the server), `wa.ts` (message texts), `line-money.ts` (what is paid and credited on a line, as SQL).
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, `mobileNav`, `roleLabels` (`Admin Pusat`, `Staf`). `src/project/installer.json`: catalog title and description. `src/project/release-notes.md`: installer catalog notes (`## 0.5.2`).
- The pieces to copy from other branches are named per step in PLAN; the old-to-new data mapping and the measured row counts are in SPEC §6.18 and §6.19.

## Good to know

- **After any change to money, use `moneyProblems()`** from `test-support.ts` in the test: it checks the whole database. Whoever issues invoices calls `applyBalance` after `issue`; whoever changes what an invoice owes calls `owedChanged` in `allocations.ts`, which cancels its transfer requests and recounts its session packages. Only `recount` in `packages.ts` writes `free`, `lot_id` and `owed`; call it after any change to a lesson, a lot or a leave. Only `issue` and `releaseVisits` write `billed_line_id`.
- The options of `Transfer & denda` are hidden settings, written only by `PUT /api/bimbel/payment-rules`. `loadMe` carries whether the menu shows `Transfer`; after a change that can alter it, call `useOutletContext<Workspace>().refresh()`.
- **Traps for phase A.** `bimbel_attendance` is the teachers' attendance and `bimbel_sessions` the weekly schedule. Fees without a price must stay reported, not billed. A voided invoice keeps its period unless the admin released it. An older Worker refuses a database with a newer migration, so an upgrade has no way back except a backup.
- **The first `bun run dev` applies 0004 to 0006 to the local `.wrangler/state`**, which still has the v0.2.1 data; there is no way back except a copy. For a browser check without touching local data, run `bun run build` and `bunx wrangler dev --config dist/bimbel/wrangler.json --port 5241 --persist-to <temp-dir>`, register `admin` on `/setup`, and run `bun run seed -- --url http://127.0.0.1:5241`.
- The invoice page is at `/app/spp`, although the menu says `Tagihan`.
- To try the alarm on a copy: stop its server, set the time in nanoseconds both in `_cf_ALARM` of `metadata.sqlite` and in `_cf_METADATA` of the object's own file (`.wrangler/state/v3/do/`), and start again. In tests, `alarmAt` and `travel` in `test-support.ts` move the clock.
- The seeded data has no arrears on its first day: a due date that has passed becomes the issue date.
- Dev server: `bun run dev -- --port 5180`. New Tailwind classes in a new file need a restart; stop the server by its PID. Local demo data exists; do not reset `.wrangler/state`.
- Browser checks used Playwright (`playwright-core` from another project's `node_modules`, Chromium in `~/.cache/ms-playwright`).
- Prototypes: `python3 -m http.server -d docs/bimbel/prototypes 8080`, start at `fase-c.html` (phase C, step by step per role), `fase-b.html` or `index.html`.
- The starter's sidebar entries cannot show a number, so the waiting transfers are counted on Beranda and on the page `Transfer`, not in the menu.
