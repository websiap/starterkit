# UlasLink: handoff

## Where the work stands (2026-12-27)

- Branch `usecase/ulaslink` of the starter's repository, worktree `../websiap-starterkit-ulaslink`. Last release: tag `ulaslink/v0.1.0`.
- 0.1.1 is prepared: its five fixes, their tests, and its notes (`src/project/release-notes.md`) are committed locally. Not pushed, tagged, or built.
- `bun run check`, `bun run test` (729 passed, 78 skipped), and `bun run init-project --check` pass.
- The upgrade was tried locally with data made by the 0.1.0 code: accounts, businesses, codes, counts, and the Maps key were kept. The plugin has no new migration; the starter's own new ones run, so 0.1.0 cannot open the database afterwards.

## Next

1. The user reviews, pushes, and asks for the release (skill `websiap-release`, tag `ulaslink/v0.1.1`). The version lives only in the tag and the notes.
2. After the release, update the page draft on `usecase/installer` (`docs/installer/content/ulaslink.md`, "What does not work yet").

## What exists

- One plugin, `src/features/ulaslink/`. Public pages: `/`, `/faq`, `/pesan`, `/r/<slug>` (the card of "Cetak QR"), `/q/<code>` (blank printed codes, signed with `QR_SECRET`).
- Hand-written HTML (print, `/r`, `/q`, the QR sheet): every value goes through `html.ts` (`escapeHtml`, `scriptJson`).
- Scans: `scan.ts` counts after the answer is sent. `/q` counts only when it goes straight to Google; with Review Gating it redirects to `/r`, which counts. HEAD is not counted.
- Card promotion: `public/shops.ts`. It shows only when a shop address is saved (Pengaturan > Penjualan kartu); otherwise `/pesan` is a 404. The public pages use the setting "Nama situs".
- `fixes.test.ts` holds one test or more for each fix of 0.1.1.

## Good to know

- Dev server for this project: `bun run dev --host 127.0.0.1 --port 5181`. Local accounts sign in by email: `admin@example.test`, owner `pemilik@example.test`, both with the starter's local password.
- The Google Maps search was tried only with a made-up Google script. Still to prove with a real key: Google accepts the key (Maps JavaScript API and Places API (New) on, billing, allowed website addresses), real suggestions appear, and the review link of the chosen place opens.
- The page of a blank code (`/q/<code>`) uses Google's older `places.Autocomplete`, which Google does not offer to new customers; Tambah Bisnis uses the newer element.
- One scan is one INSERT, billed as 3 rows written (table, index, AUTOINCREMENT), so about 33,000 scans a day on the Free plan. The dashboards count every stored scan of the listed businesses at each load, so their rows read grow with the total.
- "Pemilik Aktif" includes invited owners who have not chosen a password (the owners page calls them "Aktif" too).
- `public/og-image.webp` shows a card with the UlasLink name; it is used only while a shop is filled in.
- Known, not fixed: a very long business name widens the dashboard cards and the rating page.
