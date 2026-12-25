# Handoff: Armada

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/armada` in its own worktree, pushed to `origin`. Released: `armada/v0.1.0` (5e8c155d0); the Release workflow passed and uploaded the package for the installer. No GitHub Release, no deployed Worker.
- Done: phases 1 to 7 of `PLAN.md` (accounts by phone number, time zone, cars; booking a car; approval, changing, finishing, switching off; calendar and home; notifications; usage report with CSV), the guide for the office (`PASANG.md`), and the catalog text (`src/project/installer.json`).
- Current goal: none. The app is ready for the user to try.
- Uncommitted or half-done: none.
- Checks: `bun run check`, `bun run test`, and `bun run init-project --check` pass; every page so far checked in the browser at desktop width and 360 px.

## Next

1. The user reviews what was chosen while they were away: the text in `src/project/installer.json` (published with v0.1.0; a change needs a new version) and `PASANG.md` (log in `PLAN.md`).
2. Not checked yet: that websiap.my.id lists Armada, and an install from there to the end.
3. Open in phase 7: the app installed on a real phone. It needs a deployed Worker and an uploaded icon.
4. Tag, release, and deploy only when the user asks (skill `websiap-release`).

## What exists

- `src/project/config.ts`: combined areas, sidebar groups, phone login, role names. The plugin `src/features/armada/`: all four tables (`armada_0001_core`), `cars.ts`, `bookings.ts`, `overlap.ts` (the one collision rule), `status.ts` (the shown status, who may do what), `calendar.ts`, `schedule.ts`, `notifications.ts`, `report.ts`, `csv.ts`, `people.ts`, `time.ts`, `phone.ts`, the setting `armada.timezone`, and the tests' helpers (`test-kit.ts`: `office()`, `newCar`, `newBooking`, `travel`).
- `docs/armada/`: `SPEC.md`, `PLAN.md`, `PASANG.md` (the guide for an office's admin, in Indonesian), `spec-interactive.html` (overview and simulator, in Indonesian). `AGENTS.project.md` has the domain terms and project rules.

## Good to know

- `scripts/release.ts` smoke-tests on port 4317. When another project answers there, run it in its own network: `unshare -rn sh -c 'ip link set lo up && exec bun scripts/release.ts'`.
- Dev port for this project: 5310 (`bun run dev --port 5310`); other projects run on the same computer. Local account `admin` / `Password123!@#`; employees `081211112222` and `081333334444` with `Pegawai123`.
- This repository is public. Nothing from the earlier app may be copied into it (`AGENTS.project.md`).
- Pieces to copy from other branches, with their files: SPEC 15.
- The admins' daily pages are under `/app`, wrapped in `admin/adminPage.tsx`; only the starter's setup pages ("Sistem") stay under `/admin`.
- `/app` and `/admin` are two bundles even in combined areas. Link with `app/AreaLink.tsx`, never the router's `Link` or `PageHeader`'s `back` across them: the other area's page would be the error page. In a browser check, click the links; opening pages by address does not show it.
- After adding a page with new CSS classes, restart the dev server when they have no effect: the page's `<link>` stylesheet can stay an old copy.
- `tests/backup-lock.test.ts` calls every write method without arguments, so stack traces from `cars.ts` in a passing test log are normal.
