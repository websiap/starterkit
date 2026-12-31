# RuangDerma handoff

RuangDerma ("Donasi" until 0.2.2) is the app of `usecase/donations`, worktree `../websiap-starterkit-donations`.

## Where the work stands (2026-12-31)

Version **0.2.4 is prepared locally** (not tagged or pushed yet), on starter `main` `38c03d5139`. Latest released version on origin is `donations/v0.2.3` (`19d4fb4628`).

Prepared for 0.2.4:

- **Starter migrations**: `auth_0007_google_waiting` and `mcp_0004_token_names`. Verified with [upgrade.test.ts](../../src/features/donations/upgrade.test.ts) from the exact 0.2.3 schema across accounts, settings, starter data tables, `mcp_grants`, and all 19 `donations_*` data tables.
- **Starter features now in RuangDerma**: admin password confirmation when adding an Admin, promoting a CS to Admin, resetting an Admin password, or turning off `auth.confirmAdminChanges`; per-session rate limit on wrong current passwords when changing a password; adding a CS by Google email in Google-only mode (`google_<hex>` internal username, taken over on first Google login); Google guide no longer mentions hidden `Pendaftaran publik`; Backup page reminds that uploaded R2 files are not inside the backup file; `Koneksi MCP` install guide tabs and named/expiring manual tokens (7/30/90 days, or 1 year read-only); overlapping search/filter fix in `Pengguna` and `Kampanye` tables.
- **Release notes**: `## 0.2.4` added at the top of `src/project/release-notes.md`.

## Next

1. Review, push, and tag `donations/v0.2.4` when ready.
2. Check whether the app's page in the installer still describes older versions (e.g. `esm.sh`, Google Fonts, or `Pendaftaran publik`).
3. Duitku (PLAN phase 4), modelled on `usecase/event`. Needs a Duitku merchant account with sandbox access from the user.
4. PLAN phases 10 and 11. Phases 12 and 13 stay optional.

## Known, not fixed

- No screen makes a new donor link; the floating WhatsApp button covers the donation box on a laptop; the tab Kedaluwarsa is empty.
- Days-left note (`daysLeft` in `public/Listing.tsx`) and the default date of a campaign update (`content.ts`) take "today" from the UTC date, so between 00:00 and 07:00 WIB they are a day behind.

## What the app is

- Team accounts only, core roles shown as **Admin** and **CS** (`roleLabels`). Login by WhatsApp number (`ProjectConfig.username`).
- Sidebar: Beranda (`/app`: waiting donations, proofs to check, published campaigns), Donasi (`/app/donasi`, the queue for every team account), Laporan (`/app/laporan`, with XLSX export), then for administrators Kampanye (`/admin/kampanye`, the workspace with Laporan, Donasi, Cerita & kabar, Formulir donasi, Pengaturan), Pembayaran (`/admin/pembayaran`, bank accounts), and the starter's Pengguna, Pengaturan, Backup.
- Every CS sees every donation and may confirm a transfer; reversing a paid donation is administrator-only (`settlement.ts`). The donation detail has a "Kirim WhatsApp ke donatur" `wa.me` button: a payment reminder while pending, a thank-you with the public `/kuitansi/<invoice>` link once paid. Nothing is sent or recorded.
- Public: listing at `/` (grid only, search, category tabs), campaign page `/k/<slug>` with the donation box (guest checkout, a fixed "Donasi sekarang" bar on mobile), private invoice through its link, public kuitansi, floating WhatsApp button from `donations.csWhatsapp` (settings section "Kontak CS").
- Settings sections: Kontak CS, Halaman kampanye, Identitas & tampilan, Wilayah/zona waktu/mata uang, Keamanan & anti-spam (daily limit, Turnstile), Kuitansi.
- Nobody joins the team by signing up; an administrator makes every account (`auth.publicSignup` is hidden in `src/project/settings.overrides.ts`).
- MCP is off by default; `notes` is disabled and `donations` exposes no MCP tools, so only `auth.me` (read-only profile of the connected account) is available.
- Jobs: only `unique-allocation.release` and `asset.cleanup` remain in `JOB_KINDS`.

Migration `donations_0025_scope` dropped the tables of the features removed on 2026-11-23 (SPEC "Scope"); `donations_parties` stays because donations and assets reference it.

## Reading order

1. This file
2. [Project notes](../../AGENTS.project.md): domain terms and project rules
3. [Requirements](SPEC.md): the "Scope" section first
4. [Technical design](DESIGN.md)
5. [Implementation plan and phase checklist](PLAN.md): step status and the dated log live there
6. [Feature inventory](INVENTORY.md): reference only since 2026-11-23

## Good to know

- `scripts/release.ts` deletes `dist/` and its smoke test opens this folder's `.wrangler/state`: build a package in a fresh clone of the commit.
- Isolated browser-check state: `rm -rf /tmp/donations-ephemeral-state`, then `bunx vite --config vite.ephemeral.ts --port 5193`, then `bun run seed -- --url http://localhost:5193 --yes`. Never seed or reset the shared `.wrangler/state` (the user tests there).
- `bun run seed` makes the admin (named "Admin Donasi"), two CS accounts (`6281200000002`, `6281200000003`), three bank accounts, categories, 15 campaigns (all eight variants, IDR and MYR, every lifecycle state) and about 90 guest checkouts that are left pending, reported, given a proof, confirmed or reversed. Every donation is dated today: no API accepts a past date since imports went away.
- chrome-devtools-axi: `resize` does not change the viewport; use `emulate --viewport "1440x900x1"`. `screenshot` may print BROWSER_ERROR and still save the file. Element refs go stale after every action: re-snapshot before each click. Logging in through the form is fiddly; `eval` a `fetch('/api/auth/login', …)` instead.
- Form editor (`admin/FormEditor.tsx`): the preview sits beside the editor and is sticky once the section itself is at least 48rem wide (container query `@3xl`, reached by a 1440px window); narrower, the "Pratinjau" button opens it in a sheet.
- The QR (`uqr`) and Excel (`write-excel-file`) writers are dependencies with exact versions, each a chunk loaded only when used.
- Job tests: the object's real alarm fires during a test when work is due now, so tests enqueue in the future and run `runJobs` with a clock an hour ahead.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Financial snapshots survive account deletion. Provider callbacks and manual confirmations will share one idempotent settlement; real duplicate receipts are kept, not discarded. Donor proofs and reports never settle a gift; the settlement function is the only writer of money events. No code path sends to a donor before phase 12. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.
