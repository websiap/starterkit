# Absensi handoff

Updated 2026-12-24. Requirements: [SPEC.md](./SPEC.md). Step status: [PLAN.md](./PLAN.md).

## Where the work stands

- Phases 0 to 6 and 8 to 11 are built; phase 7 was skipped on purpose.
- Phases 10 (fixes before selling) and 11 (monthly recap) are committed on `usecase/absensi`: **not pushed, not released**.
- Latest tag: `absensi/v0.1.0` (2026-11-17). It has none of phases 10 and 11 and lacks later starter fixes, such as the account lockout fix.

## Next

1. Push. Update hono and react-router on the starter's `main` (`bun audit`), then sync.
2. Release `absensi/v0.2.0` when the user asks for it.
3. Trial at one office with real Android and iPhone devices, on a real deploy with R2. Watch CPU time, false face rejections, and GPS.
4. Before selling: a license, a privacy policy with a photo retention period, and a user guide.

## Good to know

- Local accounts: `admin` / `Password123!@#` and employee `budi` / `Permanen-Budi-123!`.
- A database at `absensi_0009` cannot go back to v0.1.0: the Worker refuses to start on a migration it does not know.
- Camera and GPS need HTTPS on a phone.
