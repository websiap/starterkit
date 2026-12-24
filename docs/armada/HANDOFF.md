# Handoff: Armada

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/armada` in its own worktree. Nothing is pushed yet: the branch exists on this computer only.
- Done: phases 1 to 6 of `PLAN.md` (accounts by phone number, time zone, cars; booking a car; approval, changing, finishing, switching off; calendar and home; notifications; usage report with CSV).
- Current goal: phase 7, ready for use.
- Uncommitted or half-done: none.
- Checks: `bun run check`, `bun run test`, and `bun run init-project --check` pass; every page so far checked in the browser at desktop width and 360 px.

## Next

1. Phase 7 of `PLAN.md`: browser checks TC-31 and TC-32, `README.md`, `PASANG.md` (the guide for the office's admin), `src/project/installer.json`. The user asked for it to follow phase 6 directly. No push, tag, release, or deploy without a request.

## What exists

- `src/project/config.ts`: combined areas, phone login, role names. The plugin `src/features/armada/`: all four tables (`armada_0001_core`), `cars.ts`, `bookings.ts`, `overlap.ts` (the one collision rule), `status.ts` (the shown status, who may do what), `calendar.ts`, `schedule.ts`, `notifications.ts`, `report.ts`, `csv.ts`, `people.ts`, `time.ts`, `phone.ts`, the setting `armada.timezone`, and the tests' helpers (`test-kit.ts`: `office()`, `newCar`, `newBooking`, `travel`).
- `docs/armada/`: `SPEC.md`, `PLAN.md`, `spec-interactive.html` (overview and simulator, in Indonesian). `AGENTS.project.md` has the domain terms and project rules.

## Good to know

- Dev port for this project: 5310 (`bun run dev --port 5310`); other projects run on the same computer. Local account `admin` / `Password123!@#`; employees `081211112222` and `081333334444` with `Pegawai123`.
- This repository is public. Nothing from the earlier app may be copied into it (`AGENTS.project.md`).
- Pieces to copy from other branches, with their files: SPEC 15.
- The starter's "Pengguna" page shows a role as "Member" (fixed text), while the account menu says "Pegawai". Changing it needs the starter.
- After adding a page with new CSS classes, restart the dev server when they have no effect: the page's `<link>` stylesheet can stay an old copy.
- `tests/backup-lock.test.ts` calls every write method without arguments, so stack traces from `cars.ts` in a passing test log are normal.
