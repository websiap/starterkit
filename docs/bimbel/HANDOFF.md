# Handoff: bimbel

## Where the work stands (2026-12-23)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`. Released: `bimbel/v0.1.0` (2026-11-25), `bimbel/v0.2.0` (2026-12-01), `bimbel/v0.2.1` (2026-12-13, the version in the public installer catalog). Nothing of phase A is released.
- PLAN phases 0–9 are done, and so is **phase A of the new payment model** (steps 1–9): programs, enrollments, invoices, payments, the upgrade from v0.2.1, and the warning for a student who is enrolled again (TC-42). The app runs on the new tables. The old tables stay, unread, until phase B.
- The user approved the SPEC on 2026-12-23, with open questions 1–4 answered (SPEC §9, decisions 12–15). Questions 5–11 stay open until phases B and C.
- The commits of phase A are local, **not pushed**. Nothing is uncommitted.
- `bun run check` and `bun run test` pass (89 test files). On a busy computer a test can pass its 5-second limit; use `--maxWorkers=2`, or rerun it alone before looking for a bug.

## Next

The user decides, each with its own request:

1. Push `usecase/bimbel` and release phase A (skill `websiap-release`). The release notes must ask for a backup first (SPEC §6.18) and say that a database with more than about 5,000 old bills needs the Workers Paid plan on that day (SPEC §6.19).
2. Phase B in PLAN: first settle open questions 5–11 that belong to it.

## What exists

- `src/features/bimbel/` is the only project plugin: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, `bimbel_0002_billing_runs`, `bimbel_0003_student_promotions`: released, never edit; `bimbel_0004_programs`: not released yet), `settings.ts`, `contract.ts` (types and parsers shared with the browser), `access.ts` (`actorOf`, `scopeBranch`), one server file per domain, `app/` (React pages), `routes/`, `seed.ts`, tests next to the code.
- Money: `programs.ts` (fee items, prices), `periods.ts` (pure: what a fee asks for in a month), `enrollments.ts`, `invoices.ts` (issue, void, overdue, report), `payments.ts` (payment = receipt), `autobilling.ts` (alarm), `preview.ts` (the browser's preview of an enrollment, same functions as the server), `wa.ts` (message texts).
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, `mobileNav`. `src/project/installer.json`: catalog title and description.
- The pieces to copy from other branches are named per step in PLAN; the old-to-new data mapping and the measured row counts are in SPEC §6.18 and §6.19.

## Good to know

- **Traps for phase A.** `bimbel_attendance` is the teachers' attendance and `bimbel_sessions` the weekly schedule. Fees without a price must stay reported, not billed. A voided invoice keeps its period unless the admin released it. An older Worker refuses a database with a newer migration, so an upgrade has no way back except a backup.
- **The first `bun run dev` applies 0004 to the local `.wrangler/state`**, which still has the v0.2.1 data; there is no way back except a copy. Step 9 found no fault in 0004, so treat it as final: once any database has applied it, never edit it. For a browser check without touching local data, copy the project without `.git`, `.wrangler`, `.dev.vars` and `node_modules` to a temporary folder, link `node_modules`, start it on another port (5181), register `admin` and run `bun run seed -- --url http://localhost:5181`. For an upgrade check, do the same with `git archive bimbel/v0.2.1`, then give its `.wrangler` to a copy of the current code.
- The invoice page is at `/app/spp`, although the menu says `Tagihan`.
- The seeded data has no arrears on its first day: a due date that has passed becomes the issue date.
- Not checked: whether GitHub Releases or deployments exist for v0.2.x, and how many bills real installs have.
- Dev server: `bun run dev -- --port 5180`. New Tailwind classes in a new file need a restart; stop the server by its PID. Local demo data exists; do not reset `.wrangler/state`.
- Browser checks used Playwright (`playwright-core` from another project's `node_modules`, Chromium in `~/.cache/ms-playwright`).
- Prototypes: `python3 -m http.server -d docs/bimbel/prototypes 8080`, start at `index.html`. They show phase A; the storage key is `bimbel-proto-v3` (`assets/data.js` and `kiosk.html`). They are the project's own older kit: the menu is in `assets/shell.js`.
- Known, not ours: on `/admin/settings` at 360 px a starter select overflows by a few pixels.
