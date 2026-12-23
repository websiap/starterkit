# Handoff: bimbel

## Where the work stands (2026-12-23)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`. Released: `bimbel/v0.1.0` (2026-11-25), `bimbel/v0.2.0` (2026-12-01), `bimbel/v0.2.1` (2026-12-13, the version in the public installer catalog). Nothing of phase A is released.
- PLAN phases 0–9 are done. **The current goal is the new payment model, phases A–C.** Phase A, steps 1–8 are done, with the warning for a student who is enrolled again (TC-42): migration `bimbel_0004_programs`, schedule functions, programs and prices, enrollments, invoices, payments, every caller switched, and all pages. The whole app now runs on the new tables; the old tariff, bill and receipt code and routes are gone. The old tables stay, unread, until phase B.
- The user approved the SPEC on 2026-12-23, with open questions 1–4 answered (SPEC §9, decisions 12–15). Questions 5–11 stay open until phases B and C.
- The commits of phase A so far are local, **not pushed**. Nothing is uncommitted.
- `bun run check` and `bun run test` pass (88 test files). On a busy computer a test can pass its 5-second limit; rerun it alone before looking for a bug.

## Next

PLAN phase A, step 9 (the user allowed it on 2026-12-23): row counts (TC-28), the backup round trip with the new tables, and a v0.2.1 database made by its own `seed` (check out tag `bimbel/v0.2.1` in a copy outside the repository), upgraded and looked at in the browser. Pushing, tagging and releasing each need their own request; the release notes must ask for a backup first (SPEC §6.18).

## What exists

- `src/features/bimbel/` is the only project plugin: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, `bimbel_0002_billing_runs`, `bimbel_0003_student_promotions`: released, never edit; `bimbel_0004_programs`: not released yet), `settings.ts`, `contract.ts` (types and parsers shared with the browser), `access.ts` (`actorOf`, `scopeBranch`), one server file per domain, `app/` (React pages), `routes/`, `seed.ts`, tests next to the code.
- Money: `programs.ts` (fee items, prices), `periods.ts` (pure: what a fee asks for in a month), `enrollments.ts`, `invoices.ts` (issue, void, overdue, report), `payments.ts` (payment = receipt), `autobilling.ts` (alarm), `preview.ts` (the browser's preview of an enrollment, same functions as the server), `wa.ts` (message texts).
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, `mobileNav`. `src/project/installer.json`: catalog title and description.
- The pieces to copy from other branches are named per step in PLAN; the old-to-new data mapping and the measured row counts are in SPEC §6.18 and §6.19.

## Good to know

- **Traps for phase A.** `bimbel_attendance` is the teachers' attendance and `bimbel_sessions` the weekly schedule. Fees without a price must stay reported, not billed. A voided invoice keeps its period unless the admin released it. An older Worker refuses a database with a newer migration, so an upgrade has no way back except a backup.
- **Do not run `bun run dev` with the existing local data until step 9 is finished.** The first start applies 0004 to `.wrangler/state`, and a later fix to 0004 would not run again. 0004 may be edited only while no database has applied it. For a browser check, copy the project without `.git`, `.wrangler`, `.dev.vars` and `node_modules` to a temporary folder, link `node_modules`, start it on another port (5181), register `admin` and run `bun run seed -- --url http://localhost:5181`.
- The seeded data has no arrears on its first day: a due date that has passed becomes the issue date.
- Not checked: whether GitHub Releases or deployments exist for v0.2.x, and how many bills real installs have.
- Dev server: `bun run dev -- --port 5180`. New Tailwind classes in a new file need a restart; stop the server by its PID. Local demo data exists; do not reset `.wrangler/state`.
- Browser checks used Playwright (`playwright-core` from another project's `node_modules`, Chromium in `~/.cache/ms-playwright`).
- Prototypes: `python3 -m http.server -d docs/bimbel/prototypes 8080`, start at `index.html`. They show phase A; the storage key is `bimbel-proto-v3` (`assets/data.js` and `kiosk.html`). They are the project's own older kit: the menu is in `assets/shell.js`.
- Known, not ours: on `/admin/settings` at 360 px a starter select overflows by a few pixels.
