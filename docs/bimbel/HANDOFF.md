# Handoff: bimbel

## Where the work stands (2026-12-24)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`. Released: `bimbel/v0.1.0`, `v0.2.0`, `v0.2.1` and **`bimbel/v0.3.0` (2026-12-23, phase A)**; the installer catalog offers v0.3.0. PLAN phases 0–9 and A are done.
- **Phase B is being built.** The user approved the prototype and questions 12–15 (decisions 19–22) on 2026-12-24. Steps 1 to 7 are done, one local commit each; the orchestrator accepted 1 to 4. Step 8 follows, then the work stops for a review.
- Committed locally, **not pushed**: everything since `bimbel/v0.3.0`. Nothing is half-done.
- `bun run check` and `bun run test` pass (95 test files, 911 tests, 8 skipped). On a busy computer a test can pass its 5-second limit; run the two halves with `--maxWorkers=2 --shard=1/2` and `2/2`, or rerun one file alone before looking for a bug.
- The user says nobody uses bimbel in production yet, only tests. Released migrations (0001 to 0004) still stay append only; 0005 is not released, but the orchestrator called it final: leave it unchanged, and ask before adding another.

## Next

PLAN phase B, step 8: the reports of SPEC §6.17 (TC-36). The tab `Per program` becomes `Laporan` with a choice Per program / Umur piutang / Saldo siswa, as in the prototype (`app-tagihan.html`). Ageing is worked out from the same rows as `Tunggakan`; balances need a new read. Then `seed.ts` with a discount, a leave and a balance (`seed.test.ts`), the two transfer request tables in the backup check of `acceptance.test.ts`, and the phone check of phase B.

Waiting for the user (through the orchestrator): what happens to months before a leave that were never billed. The current behaviour stays until then (SPEC §6.10).

Not done, each needs its own request: pushing, a GitHub Release, release notes in the installer catalog, a deployment.

## What exists

- `src/features/bimbel/` is the only project plugin: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, `bimbel_0002_billing_runs`, `bimbel_0003_student_promotions`, `bimbel_0004_programs`: released, never edit; `bimbel_0005_balance`: phase B, not released), `settings.ts`, `contract.ts` (types and parsers shared with the browser), `access.ts` (`actorOf`, `scopeBranch`), one server file per domain, `app/` (React pages), `routes/`, `seed.ts`, tests next to the code.
- Money: `programs.ts` (fee items, prices), `periods.ts` (pure: what a fee asks for in a month, with its discount), `discounts.ts`, `pauses.ts` (leave), `enrollments.ts`, `invoices.ts` (issue, void, overdue, report), `allocations.ts` (the only place that puts money on invoice lines or takes it off), `payments.ts` (payment = receipt; `hold` writes a waiting transfer, `settle` makes a payment count), `transfers.ts` (waiting transfers: list, verify, reject), `requests.ts` (bills sent with a unique code, and finding their transfer), `rules.ts` (the options of the dialog `Transfer & denda`), `balance.ts` (ledger, credit notes, refunds), `latefees.ts` (one fee per late invoice), `autobilling.ts` (the one alarm for both: the next billing run is kept beside it as `bimbel:billingAt`), `preview.ts` (the browser's preview of an enrollment, same functions as the server), `wa.ts` (message texts).
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, `mobileNav`. `src/project/installer.json`: catalog title and description.
- The pieces to copy from other branches are named per step in PLAN; the old-to-new data mapping and the measured row counts are in SPEC §6.18 and §6.19.

## Good to know

- **After any change to money, use `moneyProblems()`** from `test-support.ts` in the test: it checks the whole database. Whoever issues invoices calls `applyBalance` after `issue`; whoever changes what an invoice owes calls `cancelRequests`.
- The options of `Transfer & denda` are hidden settings, written only by `PUT /api/bimbel/payment-rules`. `loadMe` carries whether the menu shows `Transfer`; after a change that can alter it, call `useOutletContext<Workspace>().refresh()`.
- **Traps for phase A.** `bimbel_attendance` is the teachers' attendance and `bimbel_sessions` the weekly schedule. Fees without a price must stay reported, not billed. A voided invoice keeps its period unless the admin released it. An older Worker refuses a database with a newer migration, so an upgrade has no way back except a backup.
- **The first `bun run dev` applies 0004 and 0005 to the local `.wrangler/state`**, which still has the v0.2.1 data; there is no way back except a copy. For a browser check without touching local data, copy the project without `.git`, `.wrangler`, `.dev.vars` and `node_modules` to a temporary folder, link `node_modules`, start it on another port (5181), register `admin` and run `bun run seed -- --url http://localhost:5181`. For an upgrade check, do the same with `git archive bimbel/v0.2.1`, then give its `.wrangler` to a copy of the current code.
- The invoice page is at `/app/spp`, although the menu says `Tagihan`.
- To try the alarm on a copy: stop its server, set the time in nanoseconds both in `_cf_ALARM` of `metadata.sqlite` and in `_cf_METADATA` of the object's own file (`.wrangler/state/v3/do/`), and start again. In tests, `alarmAt` and `travel` in `test-support.ts` move the clock.
- The seeded data has no arrears on its first day: a due date that has passed becomes the issue date.
- Not checked: whether GitHub Releases or deployments exist for v0.2.x, and how many bills real installs have.
- Dev server: `bun run dev -- --port 5180`. New Tailwind classes in a new file need a restart; stop the server by its PID. Local demo data exists; do not reset `.wrangler/state`.
- Browser checks used Playwright (`playwright-core` from another project's `node_modules`, Chromium in `~/.cache/ms-playwright`).
- Prototypes: `python3 -m http.server -d docs/bimbel/prototypes 8080`, start at `fase-b.html` (phase B, step by step per role) or `index.html`. They are the project's own older kit: the menu is in `assets/shell.js`, the rules in `assets/data.js`, the money sheets and dialogs in `assets/billing.js`; the storage key is `bimbel-proto-v4` (`data.js` and `kiosk.html`). They have their own date (from 24 November 2026), moved on in the bar at the top; doing so runs the nightly bills and late fees. Verification is on there, off in the app.
- The starter's sidebar entries cannot show a number, so the waiting transfers are counted on Beranda and on the page `Transfer`, not in the menu.
- Known, not ours: on `/admin/settings` at 360 px a starter select overflows by a few pixels.
