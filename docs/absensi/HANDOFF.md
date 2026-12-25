# Absensi handoff

Updated 2026-12-26. Requirements: [SPEC.md](./SPEC.md). Step status: [PLAN.md](./PLAN.md).

## Where the work stands

- Phases 0 to 6 and 8 to 19 are done; phase 7 was skipped on purpose.
- Latest tag: `absensi/v0.3.0` (2026-12-26, commit `d72a87580`), with phases 13 to 16.
- Phase 18 (the day card on the employee's home screen, check-out that finishes overtime) and the starter up to `f549529e7` are on `usecase/absensi`: pushed, **not released**.
- Phase 19 (punches outside the area that an admin approves, "Lapor ke admin", and "Perlu dicek") is committed, **not released**. Check with `git status` whether it is pushed. It adds migration `absensi_0012_exceptions`.

## Next

1. Release phases 18 and 19 when the user asks (0.4.0: there is a new migration).
2. Trial at one office with real Android and iPhone devices, on a real deploy with R2. Watch CPU time, false face rejections, and GPS.
3. Before selling: a license, a privacy policy with a photo retention period, and a user guide.

## Good to know

- Demo data: `bun run seed` with `bun run dev` running and no employees yet (SPEC, "Demo data"). `--remote` has not been tried against a deployed app.
- Local accounts: `admin` / `Password123!@#`; the local data holds the demo employees (SPEC, "Demo data"), who start with the same password and replace it at the first login.
- `bun run dev` applies a new migration as soon as a page is opened. Editing that migration afterwards leaves the local database with the draft (it happened with `absensi_0010` on 2026-12-26 and was repaired by hand): write it in full before saving.
- A database at `absensi_0012` cannot go back to v0.3.0, one at `absensi_0010` or later to v0.2.0, nor one at `absensi_0009` to v0.1.0: the Worker refuses to start on a migration it does not know.
- The hono, react-router, and vite updates `bun audit` suggests were tried on 2026-12-24 (absensi passed all tests with them) and dropped by the user as not significant enough (PR #31, closed).
- Camera and GPS need HTTPS on a phone.
