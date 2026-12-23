# Handoff: bimbel

## Where the work stands (2026-12-24)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`. Released: `bimbel/v0.1.0`, `v0.2.0`, `v0.2.1` and **`bimbel/v0.3.0` (2026-12-23, phase A)**; the installer catalog offers v0.3.0. PLAN phases 0–9 and A are done.
- **Phase B is approved; step 0 is waiting for the user's review.** The answers to questions 5–7 are decisions 16–18 (SPEC §9). SPEC §6.9–6.13 and 6.17 hold the final rules, and the prototype shows every flow of TC-29 to TC-36.
- Committed locally, **not pushed**: the phase B documents and prototype, in the commit that holds this file. Nothing is half-done. No file in `src/` changed since v0.3.0 and no migration exists for phase B.
- `bun run check` and `bun run test` pass (89 test files). On a busy computer a test can pass its 5-second limit; use `--maxWorkers=2`, or rerun it alone before looking for a bug.
- The user says nobody uses bimbel in production yet, only tests. Released migrations still stay append only.

## Next

1. The user reviews the prototype, starting at `fase-b.html`, and answers SPEC §11, questions 12–15 (each has a recommendation, and SPEC is written with it). Change SPEC and prototype together if something differs, then tick step 0.
2. Only then PLAN phase B, step 1: migration `bimbel_0005_balance` with its old-data test.

Not done, each needs its own request: pushing, a GitHub Release, release notes in the installer catalog, a deployment.

## What exists

- `src/features/bimbel/` is the only project plugin: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, `bimbel_0002_billing_runs`, `bimbel_0003_student_promotions`, `bimbel_0004_programs`: all released, never edit), `settings.ts`, `contract.ts` (types and parsers shared with the browser), `access.ts` (`actorOf`, `scopeBranch`), one server file per domain, `app/` (React pages), `routes/`, `seed.ts`, tests next to the code.
- Money: `programs.ts` (fee items, prices), `periods.ts` (pure: what a fee asks for in a month), `enrollments.ts`, `invoices.ts` (issue, void, overdue, report), `payments.ts` (payment = receipt), `autobilling.ts` (alarm), `preview.ts` (the browser's preview of an enrollment, same functions as the server), `wa.ts` (message texts).
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, `mobileNav`. `src/project/installer.json`: catalog title and description.
- The pieces to copy from other branches are named per step in PLAN; the old-to-new data mapping and the measured row counts are in SPEC §6.18 and §6.19.

## Good to know

- **Traps for phase A.** `bimbel_attendance` is the teachers' attendance and `bimbel_sessions` the weekly schedule. Fees without a price must stay reported, not billed. A voided invoice keeps its period unless the admin released it. An older Worker refuses a database with a newer migration, so an upgrade has no way back except a backup.
- **The first `bun run dev` applies 0004 to the local `.wrangler/state`**, which still has the v0.2.1 data; there is no way back except a copy. For a browser check without touching local data, copy the project without `.git`, `.wrangler`, `.dev.vars` and `node_modules` to a temporary folder, link `node_modules`, start it on another port (5181), register `admin` and run `bun run seed -- --url http://localhost:5181`. For an upgrade check, do the same with `git archive bimbel/v0.2.1`, then give its `.wrangler` to a copy of the current code.
- The invoice page is at `/app/spp`, although the menu says `Tagihan`.
- The seeded data has no arrears on its first day: a due date that has passed becomes the issue date.
- Not checked: whether GitHub Releases or deployments exist for v0.2.x, and how many bills real installs have.
- Dev server: `bun run dev -- --port 5180`. New Tailwind classes in a new file need a restart; stop the server by its PID. Local demo data exists; do not reset `.wrangler/state`.
- Browser checks used Playwright (`playwright-core` from another project's `node_modules`, Chromium in `~/.cache/ms-playwright`).
- Prototypes: `python3 -m http.server -d docs/bimbel/prototypes 8080`, start at `fase-b.html` (phase B, step by step per role) or `index.html`. They are the project's own older kit: the menu is in `assets/shell.js`, the rules in `assets/data.js`, the money sheets and dialogs in `assets/billing.js`; the storage key is `bimbel-proto-v4` (`data.js` and `kiosk.html`). They have their own date (from 24 November 2026), moved on in the bar at the top; doing so runs the nightly bills and late fees. Verification is on there, off in the app.
- The starter's sidebar entries cannot show a number, so the waiting transfers are counted on Beranda and on the page `Transfer`, not in the menu.
- Known, not ours: on `/admin/settings` at 360 px a starter select overflows by a few pixels.
