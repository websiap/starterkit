# Handoff: Armada

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-30)

- Repository and branch: `usecase/armada` in its own worktree. Released: `armada/v0.1.0` (5e8c155d0). No deployed Worker by us.
- Done: phases 1 to 7 of `PLAN.md`, and four faults of 0.1.0 fixed for a future 0.1.1 (log in `PLAN.md`): Google login off for good, phone numbers on the users page, the highlighted menu entry, whole names in the calendar's month. The notes for 0.1.1 are in `src/project/release-notes.md`.
- Not pushed: the commits of 2026-12-30. Not tagged: 0.1.1.
- Uncommitted or half-done: none.
- Checks: `bun run check`, `bun run test`, and `bun run init-project --check` pass; the changed pages checked in the browser at 1280, 768, and 360 px.

## Next

1. The user reviews and pushes; then 0.1.1 is tagged when they ask (skill `websiap-release`). No migration of armada's own is new; the starter's `auth_0007_google_waiting` is, so the notes start with the backup.
2. Found, not fixed (the user decides):
   - "Pemesan" in Pesan Mobil and the search of Semua Pesanan do not find a number typed with `+62`, spaces, or dashes ("Pemesan" not with `08…` either). `numberSearch` in `phone.ts` would do it.
   - A page that does not exist under `/app` highlights "Beranda" (starter, `useCurrentItem` in `src/ui/Shell.tsx`).
   - The starter's text writes "member" where this project says "Pegawai" (the setting "Minta kata sandi saat mengubah akun admin").
3. Not checked yet: that websiap.my.id lists Armada, an install from there to the end, and the app on a real phone (needs a deployed Worker and an uploaded icon).

## What exists

- `src/project/config.ts`: combined areas, sidebar groups, phone login, role names. `settings.overrides.ts` hides public signup and Google login; `testing.ts` gives the starter's own Google tests their settings back. The plugin `src/features/armada/`: all four tables (`armada_0001_core`), `cars.ts`, `bookings.ts`, `overlap.ts` (the one collision rule), `status.ts` (the shown status, who may do what), `calendar.ts`, `schedule.ts`, `notifications.ts`, `report.ts`, `csv.ts`, `people.ts`, `time.ts`, `phone.ts`, the setting `armada.timezone`, and the tests' helpers (`test-kit.ts`: `office()`, `newCar`, `newBooking`, `travel`).
- `docs/armada/`: `SPEC.md`, `PLAN.md`, `PASANG.md` (the guide for an office's admin, in Indonesian), `spec-interactive.html` (overview and simulator, in Indonesian). `AGENTS.project.md` has the domain terms and project rules.

## Good to know

- `admin/Users.tsx` is a copy of the starter's users page (its search text and columns cannot be changed from here); the dialogs are the starter's. Compare the two after a merge that changes `src/features/auth/admin/Users.tsx`.
- `scripts/release.ts` smoke-tests on port 4317. When another project answers there, run it in its own network: `unshare -rn sh -c 'ip link set lo up && exec bun scripts/release.ts'`.
- Dev port for this project: 5310 (`bun run dev --port 5310`); other projects run on the same computer. Local account `admin` / `Password123!@#`; employees `081211112222` and `081333334444` with `Pegawai123`; `081255556666` (a long name) has never signed in.
- This repository is public. Nothing from the earlier app may be copied into it (`AGENTS.project.md`).
- Pieces to copy from other branches, with their files: SPEC 15.
- The admins' daily pages are under `/app`, wrapped in `admin/adminPage.tsx`; only the starter's setup pages ("Sistem") stay under `/admin`.
- `/app` and `/admin` are two bundles even in combined areas. Link with `app/AreaLink.tsx`, never the router's `Link` or `PageHeader`'s `back` across them: the other area's page would be the error page. In a browser check, click the links; opening pages by address does not show it.
- After adding a page with new CSS classes, restart the dev server when they have no effect: the page's `<link>` stylesheet can stay an old copy.
- `tests/backup-lock.test.ts` calls every write method without arguments, so stack traces from `cars.ts` in a passing test log are normal.
