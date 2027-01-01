# Absensi handoff

Updated 2027-01-01. Requirements: [SPEC.md](./SPEC.md). Step status: [PLAN.md](./PLAN.md).

## Where the work stands

- Phases 0 to 6 and 8 to 20 are done; phase 7 was skipped on purpose.
- Latest tag: `absensi/v0.4.1`.
- Prepared locally for `absensi/v0.4.2` (not tagged yet): starter merged up to `34fa3d537f` (PR #51, including `DataTable` mobile cards, `NativeSelect`, `FileUpload`, `StatusBadge`, touch sizing, and build-time asset cache headers); `mobileCards` enabled on all 7 admin tables (Reports, Employees, Overtime, Leave, Shifts, Locations, Holidays) with mobile wrapping fixes (`sm:line-clamp-2` and `sm:whitespace-nowrap` in Leave, `sm:max-w-xs` in Overtime, `sm:whitespace-nowrap` in Shifts) and `–` placeholders for empty evidence/photo cells; and `src/project/release-notes.md` (`## 0.4.2`).
- No new migrations since `absensi/v0.4.1`.
- Nothing is half-done.

## Next

1. Review the `0.4.2` release notes and tag `absensi/v0.4.2` once approved.
2. Trial at one office with real Android and iPhone devices, on a real deploy with R2. Watch CPU time, false face rejections, and GPS.
3. Before selling: a license, a privacy policy with a photo retention period, and a user guide.

## Good to know

- Demo data: `bun run seed` with `bun run dev` running and no employees yet (SPEC, "Demo data"). `--remote` has not been tried against a deployed app.
- Local accounts: `admin` / `Password123!@#`; local data holds demo employees (SPEC, "Demo data"), who start with the same password and replace it at first login.
- `bun run dev` applies a new migration as soon as a page is opened. Write migrations in full before saving; editing an applied migration breaks the local database.
- A database at `0.4.1` (`auth_0007_google_waiting`, `mcp_0004_token_names`) cannot go back to `0.4.0`; `absensi_0012` cannot go back to v0.3.0; `absensi_0010` or later to v0.2.0; `absensi_0009` to v0.1.0.
- `src/project/theme.css` overrides `--input` (`#d1d5db` light, `#2a3858` dark), so the starter's higher-contrast `--input` (`#7e9181` light, `#5f7165` dark) is not active here.
- Changes to admin accounts need the acting admin's own password (`auth.confirmAdminChanges`). Outside `/admin/users`, only the reset dialog of `/admin/employees` is affected.
- `McpGuide.tsx` (starter) mentions "catatan pengguna" even though `notes` is disabled here; MCP currently exposes only `auth.me` (no absensi tools). Inter is served locally from `src/project/fonts/` (OFL).
- Camera and GPS need HTTPS on a phone.
