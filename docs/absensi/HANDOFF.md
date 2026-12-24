# Absensi handoff

Updated 2026-12-24. Requirements: [SPEC.md](./SPEC.md). Step status: [PLAN.md](./PLAN.md).

## Where the work stands

- Phases 0 to 6 and 8 to 11 are built; phase 7 was skipped on purpose.
- Phases 10 (fixes before selling) and 11 (monthly recap) are pushed on `usecase/absensi`: **not released**.
- Latest tag: `absensi/v0.1.0` (2026-11-17). It has none of phases 10 and 11 and lacks later starter fixes, such as the account lockout fix.

## Next

1. Release `absensi/v0.2.0` when the user asks for it.
2. Trial at one office with real Android and iPhone devices, on a real deploy with R2. Watch CPU time, false face rejections, and GPS.
3. Before selling: a license, a privacy policy with a photo retention period, and a user guide.

## Good to know

- Local accounts: `admin` / `Password123!@#` and employee `budi` / `Permanen-Budi-123!`.
- A database at `absensi_0009` cannot go back to v0.1.0: the Worker refuses to start on a migration it does not know.
- The hono, react-router, and vite updates `bun audit` suggests were tried on 2026-12-24 (absensi passed all tests with them) and dropped by the user as not significant enough (PR #31, closed).
- Camera and GPS need HTTPS on a phone.
