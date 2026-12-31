# UlasLink: handoff

## Where the work stands (2026-12-31)

- Branch `usecase/ulaslink` of the starter's repository, worktree `../websiap-starterkit-ulaslink`. Last release: tag `ulaslink/v0.1.1`.
- 0.1.2 is prepared on top of the latest starter (`main` `38c03d5139`): `upgrade.test.ts` (covers `mcp_0004_token_names` across all 11 persistent tables) and the `0.1.2` release notes (`src/project/release-notes.md`) are committed locally. Not pushed, tagged, or released.
- One starter migration is new since 0.1.1: `mcp_0004_token_names` (adds `name` to `mcp_grants`), so 0.1.1 cannot open the database afterwards.
- `bun run check`, `bun run init-project --check`, and `bun run test --maxWorkers=2` pass.

## Next

1. Review the prepared commits, push, and ask for the release (skill `websiap-release`, tag `ulaslink/v0.1.2`). The version lives only in the tag and the notes.
2. After the release, update the page draft on `usecase/installer` (`docs/installer/content/ulaslink.md`, "What does not work yet").

## What exists

- One plugin, `src/features/ulaslink/`. Public pages: `/`, `/faq`, `/pesan`, `/r/<slug>` (the card of "Cetak QR"), `/q/<code>` (blank printed codes, signed with `QR_SECRET`).
- Hand-written HTML (print, `/r`, `/q`, the QR sheet): every value goes through `html.ts` (`escapeHtml`, `scriptJson`).
- Scans: `scan.ts` counts after the answer is sent. `/q` counts only when it goes straight to Google; with Review Gating it redirects to `/r`, which counts. HEAD is not counted.
- Card promotion: `public/shops.ts`. It shows only when a shop address is saved (Pengaturan > Penjualan kartu); otherwise `/pesan` is a 404. The public pages use the setting "Nama situs".
- `fixes.test.ts` holds tests for the 0.1.1 fixes; `upgrade.test.ts` proves the 0.1.1 -> 0.1.2 database upgrade preserves every row in all 11 persistent tables (`users`, `settings`, `auth_google_identities`, `auth_recovery_codes`, `auth_verified_emails`, `auth_google_waiting`, `brand_assets`, `mcp_grants`, `auth_tokens`, `businesses`, `scan_events`).
- MCP is enabled in the starter and currently exposes only `auth.me` (read own profile); `notes` is disabled and `ulaslink` registers no MCP tools.

## Good to know

- Dev server for this project: `bun run dev --host 127.0.0.1 --port 5181`. Local accounts sign in by email: `admin@example.test`, owner `pemilik@example.test`, both with the starter's local password.
- The Google Maps search was tried only with a made-up Google script. Still to prove with a real key: Google accepts the key (Maps JavaScript API and Places API (New) on, billing, allowed website addresses), real suggestions appear, and the review link of the chosen place opens.
- The page of a blank code (`/q/<code>`) uses Google's older `places.Autocomplete`, which Google does not offer to new customers; Tambah Bisnis uses the newer element (`PlaceAutocompleteElement`).
- One scan is one INSERT, billed as 3 rows written (table, index, AUTOINCREMENT), so about 33,000 scans a day on the Free plan. The dashboards count every stored scan of the listed businesses at each load, so their rows read grow with the total.
- "Pemilik Aktif" includes invited owners who have not chosen a password (the owners page calls them "Aktif" too).
- `public/og-image.webp` shows a card with the UlasLink name; it is used only while a shop is filled in.
- Public pages load `Fraunces` and `Work Sans` from Google Fonts (`src/features/ulaslink/public/Shell.tsx`).
- UlasLink replaces `/admin/users`, `/api/admin/users`, and `/api/admin/users/:id` and enforces a single Super admin (`ulaslink_single_admin`). Starter setting `auth.confirmAdminChanges` ("Minta kata sandi saat mengubah akun admin") still appears in Pengaturan > Akun & Login even though UlasLink's replaced Pengguna page has no admin-creation, promotion, or admin-password-reset actions; turning that setting off asks for the admin's own password. Similarly, starter `auth.loginMode` (`google-only`) is visible in Pengaturan > Akun & Login, though UlasLink's replaced Pengguna page only invites owners with activation links.
- Known, not fixed: a very long business name widens the dashboard cards and the rating page.
