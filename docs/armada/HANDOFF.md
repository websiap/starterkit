# Handoff: Armada

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/armada` in its own worktree. Nothing is pushed yet: the branch exists on this computer only.
- Done: phases 1 and 2 of `PLAN.md` (accounts by phone number, time zone, cars; booking a car, own bookings, cancelling one's own).
- Current goal: phase 3, approval and the rest of a booking's life.
- Uncommitted or half-done: none.
- Checks: `bun run check`, `bun run test`, and `bun run init-project --check` pass; every page so far checked in the browser at desktop width and 360 px.

## Next

1. Phase 3, step 1 of `PLAN.md`. The user asked for phases 1 to 6 in order; stop after phase 6, or earlier when something needs the user or the starter.
2. In phase 3: prove with a test that the plugin's `afterWrite` runs after the starter's `updateUser`, inside the write lock. If it does not, stop and ask.

## What exists

- `src/project/config.ts`: combined areas, phone login, role names. The plugin `src/features/armada/`: all four tables (`armada_0001_core`), `cars.ts`, `bookings.ts`, `overlap.ts` (the one collision rule), `status.ts` (the shown status, who may do what), `time.ts`, `phone.ts`, the setting `armada.timezone`, and the tests' helpers (`test-kit.ts`: `office()`, `newCar`, `newBooking`, `travel`).
- `docs/armada/`: `SPEC.md`, `PLAN.md`, `spec-interactive.html` (overview and simulator, in Indonesian). `AGENTS.project.md` has the domain terms and project rules.

## Good to know

- Dev port for this project: 5310 (`bun run dev --port 5310`); other projects run on the same computer. Local account `admin` / `Password123!@#`; employees `081211112222` and `081333334444` with `Pegawai123`.
- This repository is public. Nothing from the earlier app may be copied into it (`AGENTS.project.md`).
- Pieces to copy from other branches, with their files: SPEC 15.
- The starter's "Pengguna" page shows a role as "Member" (fixed text), while the account menu says "Pegawai". Changing it needs the starter.
- After adding a page with new CSS classes, restart the dev server when they have no effect: the page's `<link>` stylesheet can stay an old copy.
- `tests/backup-lock.test.ts` calls every write method without arguments, so stack traces from `cars.ts` in a passing test log are normal.
