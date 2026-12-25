# Absensi handoff

Updated 2026-12-26. Requirements: [SPEC.md](./SPEC.md). Step status: [PLAN.md](./PLAN.md).

## Where the work stands

- Phases 0 to 6 and 8 to 11 are built; phase 7 was skipped on purpose.
- Phases 10 (fixes before selling) and 11 (monthly recap) are released as `absensi/v0.2.0`.
- Phase 13 (grouped admin menu, `bun run seed`, filters on one row, period end day, 24-hour shift set, midnight shift fix) is on `usecase/absensi`: pushed, **not released**. The user postponed the release (it would be `absensi/v0.3.0`).
- Phase 15 (work days per shift, migration `absensi_0010`) is on `usecase/absensi`: pushed, **not released**.
- Phase 14 (taking back an approved leave, withdrawing a pending one, dashboard fixes for night shifts and days off) is on `usecase/absensi`: pushed, **not released**.
- Phase 16 (repairs for payroll: deleting a manual row, correcting incidental overtime, "Hitung ulang", earlier shift hours; migration `absensi_0011`) is on `usecase/absensi`: pushed, **not released**.
- Latest tag: `absensi/v0.2.0` (2026-12-24). `absensi/v0.1.0` has none of phases 10 and 11 and lacks later starter fixes, such as the account lockout fix.

## Next

1. Trial at one office with real Android and iPhone devices, on a real deploy with R2. Watch CPU time, false face rejections, and GPS.
2. Before selling: a license, a privacy policy with a photo retention period, and a user guide.

## Good to know

- Demo data: `bun run seed` with `bun run dev` running and no employees yet (SPEC, "Demo data"). `--remote` has not been tried against a deployed app.
- Local accounts: `admin` / `Password123!@#`; the local data holds the demo employees (SPEC, "Demo data"), who start with the same password and replace it at the first login.
- `bun run dev` applies a new migration as soon as a page is opened. Editing that migration afterwards leaves the local database with the draft (it happened with `absensi_0010` on 2026-12-26 and was repaired by hand): write it in full before saving.
- A database at `absensi_0010` or later cannot go back to v0.2.0, nor one at `absensi_0009` to v0.1.0: the Worker refuses to start on a migration it does not know.
- The hono, react-router, and vite updates `bun audit` suggests were tried on 2026-12-24 (absensi passed all tests with them) and dropped by the user as not significant enough (PR #31, closed).
- Camera and GPS need HTTPS on a phone.
