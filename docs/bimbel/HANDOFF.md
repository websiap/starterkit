# Handoff: bimbel

## Where the work stands (2026-12-23)

- Branch `usecase/bimbel` in the worktree `../websiap-starterkit-bimbel`. Released: `bimbel/v0.1.0` (2026-11-25), `bimbel/v0.2.0` (2026-12-01), `bimbel/v0.2.1` (2026-12-13, the version in the public installer catalog). The plugin's code is still exactly that of v0.2.1; the branch adds only starter merges.
- PLAN phases 0–9 are done. **The current goal is the new payment model, phases A–C.** Written so far: the documents (SPEC, PLAN, terms, `spec-interactive.html`) and the phase A prototype in `docs/bimbel/prototypes/`. No code, no migration.
- The user approved the SPEC on 2026-12-23, with open questions 1–4 answered (SPEC §9, decisions 12–15). Questions 5–11 stay open until phases B and C; question 12 (is the DP paid at registration?) is needed for phase A.
- The commits with these documents and the prototype are local, **not pushed**. Nothing is uncommitted.
- `bun run check` and `bun run test` pass (81 test files) with the documents and prototype in place.

## Next

PLAN phase A, step 1 waits for the user: review the prototype and answer open question 12. Work their remarks into the prototype and SPEC, tick step 1, then start step 2, the migration with its old-data test.

## What exists

- `src/features/bimbel/` is the only project plugin: `plugin.ts` (RPC entries, only delegates), `migrations.ts` (`bimbel_0001_core`, `bimbel_0002_billing_runs`, `bimbel_0003_student_promotions`: released, never edit), `settings.ts`, `contract.ts` (types and parsers shared with the browser), `access.ts` (`actorOf`, `scopeBranch`), one server file per domain, `app/` (React pages), `routes/`, `seed.ts`, tests next to the code.
- Phase A replaces `tariffs.ts`, the bill part of `billing.ts`, and `payments.ts`, and touches `autobilling.ts`, `cash.ts`, `students.ts`, `dashboard.ts`, `branches.ts` (code lock) and `seed.ts`. Tests that assert the old behaviour: billing, cash, students, dashboard, seed, acceptance.
- `src/project/config.ts`: `home` and `notes` off, `areas: 'combined'`, `mobileNav`. `src/project/installer.json`: catalog title and description.
- The pieces to copy from other branches are named per step in PLAN; the old-to-new data mapping and the measured row counts are in SPEC §6.18 and §6.19.

## Good to know

- **Traps for phase A.** `bimbel_attendance` is the teachers' attendance and `bimbel_sessions` the weekly schedule. Fees without a price must stay reported, not billed. A cancelled bill keeps its period. SQLite cannot change a `CHECK`: `cash` is rebuilt. An older Worker refuses a database with a newer migration, so an upgrade has no way back except a backup.
- The draft migration SQL used to check SPEC §6.18 was throwaway and is not in the repository; the real one is written in phase A, step 2, with its test.
- Not checked: whether GitHub Releases or deployments exist for v0.2.x, and how many bills real installs have.
- Dev server: `bun run dev -- --port 5180`. New Tailwind classes in a new file need a restart; stop the server by its PID. Local demo data exists; do not reset `.wrangler/state`.
- Browser checks used Playwright (`playwright-core` from another project's `node_modules`, Chromium in `~/.cache/ms-playwright`).
- Prototypes: `python3 -m http.server -d docs/bimbel/prototypes 8080`, start at `index.html`. They show phase A; the storage key is `bimbel-proto-v3` (`assets/data.js` and `kiosk.html`). They are the project's own older kit: the menu is in `assets/shell.js`.
- Known, not ours: on `/admin/settings` at 360 px a starter select overflows by a few pixels.
