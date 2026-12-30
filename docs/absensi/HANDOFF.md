# Absensi handoff

Updated 2026-12-31. Requirements: [SPEC.md](./SPEC.md). Step status: [PLAN.md](./PLAN.md).

## Where the work stands

- Phases 0 to 6 and 8 to 20 are done; phase 7 was skipped on purpose.
- Latest tag: `absensi/v0.4.0` (2026-12-26, commit `f5af9a03c`), with phases 18 (the day card) and 19 (punches outside the area that an admin approves, "Lapor ke admin", "Perlu dicek").
- Prepared locally for `absensi/v0.4.1` (not tagged yet): the starter up to `38c03d5139` (PR #45), the "Reset kata sandi" dialog of `/admin/employees` asking for the acting admin's own password when the employee's account is an admin (`d0ebfd576`, `role` added to employee list), self-hosted Inter variable fonts in `src/project/fonts/` (no Google Fonts requests), `src/features/absensi/upgrade.test.ts` (v0.4.0 to 0.4.1 across all 25 persistent tables), `src/features/absensi/fonts.test.ts`, and `src/project/release-notes.md`.
- Nothing is half-done.

## Next

1. Review the `0.4.1` release notes and tag `absensi/v0.4.1` once approved.
2. Trial at one office with real Android and iPhone devices, on a real deploy with R2. Watch CPU time, false face rejections, and GPS.
3. Before selling: a license, a privacy policy with a photo retention period, and a user guide.

## Good to know

- Demo data: `bun run seed` with `bun run dev` running and no employees yet (SPEC, "Demo data"). `--remote` has not been tried against a deployed app.
- Local accounts: `admin` / `Password123!@#`; the local data holds the demo employees (SPEC, "Demo data"), who start with the same password and replace it at the first login.
- `bun run dev` applies a new migration as soon as a page is opened. Editing that migration afterwards leaves the local database with the draft (it happened with `absensi_0010` on 2026-12-26 and was repaired by hand): write it in full before saving.
- A database at `0.4.1` (`auth_0007_google_waiting`, `mcp_0004_token_names`) cannot go back to `0.4.0`; one at `absensi_0012` cannot go back to v0.3.0, one at `absensi_0010` or later to v0.2.0, nor one at `absensi_0009` to v0.1.0: the Worker refuses to start on a migration it does not know.
- The hono, react-router, and vite updates `bun audit` suggests were tried on 2026-12-24 (absensi passed all tests with them) and dropped by the user as not significant enough (PR #31, closed).
- Changes to admin accounts need the acting admin's own password (`auth.confirmAdminChanges`). In this project only the reset dialog of `/admin/employees` is concerned outside `/admin/users`: `createEmployee` always makes a member, and the import that can create admins (`routes/api/admin/import.ts`) exists only in `bun run dev`.
- `McpGuide.tsx` (starter) mentions "catatan pengguna" even though `notes` is disabled here; and MCP currently exposes only `auth.me` (no absensi tools). Inter is served locally from `src/project/fonts/` (OFL) so SPA pages make no requests to Google Fonts.
- Camera and GPS need HTTPS on a phone.
