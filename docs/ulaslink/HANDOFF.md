# UlasLink: handoff

## Where the work stands (2027-01-01)

- Branch `usecase/ulaslink` of the starter's repository, worktree `../websiap-starterkit-ulaslink`. Last release: tag `ulaslink/v0.1.3`.
- 0.1.4 is prepared locally on top of starter `main` (`8486c30469`):
  - Public pages (`/`, `/faq`, `/pesan`, and 404) now serve `Fraunces` (optical size `9..144`, weight `600`, OFL) and `Work Sans` (variable weight `400..600`, OFL) from `src/project/fonts/` via `src/project/public.css` (`latin` and `latin-ext` woff2 subsets with `font-display: swap`). The Google Fonts `<link>` and `preconnect` tags were removed from `src/features/ulaslink/public/Shell.tsx`.
  - Regression test added in `src/features/ulaslink/fixes.test.ts` verifying no public page HTML references `fonts.googleapis.com` or `fonts.gstatic.com`.
  - Release notes for `0.1.4` are at the top of `src/project/release-notes.md`.
- No new migrations since `ulaslink/v0.1.3`.
- `bun run check`, `bun run init-project --check`, and the full `bun run test --maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` pass.

## Next

1. Review the local commits, push, and ask for the release (skill `websiap-release`, tag `ulaslink/v0.1.4`). The version lives only in the tag and the notes.
2. After the release, update the page draft on `usecase/installer` (`docs/installer/content/ulaslink.md`, "What does not work yet").

## What exists

- One plugin, `src/features/ulaslink/`. Public pages: `/`, `/faq`, `/pesan`, `/r/<slug>` (the card of "Cetak QR"), `/q/<code>` (blank printed codes, signed with `QR_SECRET`).
- Hand-written HTML (print, `/r`, `/q`, the QR sheet): every value goes through `html.ts` (`escapeHtml`, `scriptJson`).
- Scans: `scan.ts` counts after the answer is sent. `/q` counts only when it goes straight to Google; with Review Gating it redirects to `/r`, which counts. HEAD is not counted.
- Card promotion: `public/shops.ts`. It shows only when a shop address is saved (Pengaturan > Penjualan kartu); otherwise `/pesan` is a 404. The public pages use the setting "Nama situs".
- `fixes.test.ts` holds tests for the 0.1.1, 0.1.3, and 0.1.4 fixes; `upgrade.test.ts` proves the 0.1.1 -> 0.1.2 database upgrade preserves every row in all 11 persistent tables (`users`, `settings`, `auth_google_identities`, `auth_recovery_codes`, `auth_verified_emails`, `auth_google_waiting`, `brand_assets`, `mcp_grants`, `auth_tokens`, `businesses`, `scan_events`).
- MCP is enabled in the starter and currently exposes only `auth.me` (read own profile); `notes` is disabled and `ulaslink` registers no MCP tools.
- Self-hosted fonts for public pages live in `src/project/fonts/` (`fraunces-latin.woff2`, `fraunces-latin-ext.woff2`, `work-sans-latin.woff2`, `work-sans-latin-ext.woff2`, `OFL-fraunces.txt`, `OFL-work-sans.txt`).

## Good to know

- Dev server for this project: `bun run dev --host 127.0.0.1 --port 5181`. Local accounts sign in by email: `admin@example.test`, owner `pemilik@example.test`, both with the starter's local password.
- The Google Maps search (on Tambah Bisnis and `/q/<code>`) was tried only with a made-up Google script. Still to prove with a real key: Google accepts the key (Maps JavaScript API and Places API (New) on, billing, allowed website addresses), real suggestions appear, and the review link of the chosen place opens.
- One scan is one INSERT, billed as 3 rows written (table, index, AUTOINCREMENT), so about 33,000 scans a day on the Free plan. The dashboards count every stored scan of the listed businesses at each load, so their rows read grow with the total.
- "Pemilik Aktif" includes invited owners who have not chosen a password (the owners page calls them "Aktif" too).
- `public/og-image.webp` shows a card with the UlasLink name; it is used only while a shop is filled in.
- UlasLink replaces `/admin/users`, `/api/admin/users`, and `/api/admin/users/:id` and enforces a single Super admin (`ulaslink_single_admin`). Starter setting `auth.loginMode` (`google-only`) is still visible in Pengaturan > Akun & Login, though UlasLink's replaced Pengguna page only invites owners with activation links.
- Known, not fixed: a very long business name widens the dashboard cards and the rating page.
- Workers static assets serve `/assets/*.woff2` with `public, max-age=0, must-revalidate` by default (there is no `public/_headers` file in this repository).
