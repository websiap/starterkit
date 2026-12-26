# RuangDerma handoff

RuangDerma ("Donasi" until 0.2.2) is the app of `usecase/donations`, worktree `../websiap-starterkit-donations`.

## Where the work stands (2026-12-26)

Version **0.2.3 is prepared and committed locally: not pushed, not tagged**. The latest release is `donations/v0.2.2`.

- **Name**: `appName` and the installer title are RuangDerma. Technical names stay. The starter names the session cookie after the app, so `src/project/worker.ts` (now `main` in `wrangler.jsonc`) still accepts `donasi_session`. Backup files are now called `backup-ruangderma-...`; nothing reads that name.
- **Signing up is closed**: `auth.publicSignup` is hidden (`src/project/settings.overrides.ts`), and migration `donations_0027_close_signup` deletes a saved value. It covers new Google accounts too. Existing accounts stay.
- **Bagikan** gives other apps the campaign's full address on the site that the visitor is on.
- **No code from another site** any more (esm.sh is gone). Only Turnstile, when an administrator turns it on, loads a script from outside.
- **Release notes** of every version are in `src/project/release-notes.md`.

Checked: typecheck, all tests, `init-project --check`; a real 0.2.2 app with data and signing up open, upgraded in place (sessions, donor links, accounts, donations, own name) and restored from its backup into a new database; the built app in a browser at 1440 and 390 wide, with no request to another site; the Excel file opened with openpyxl.

## Next

1. Push, then release `donations/v0.2.3` (skill `websiap-release`: build the package first and check `notes` in `release.json`). Only when the user asks.
2. The app's page in the installer still describes 0.2.2: its name, "Pendaftaran publik", the Bagikan limitation, and esm.sh and Google Fonts under "Dikirim ke mana".
3. Duitku (PLAN phase 4), modelled on `usecase/event`. Needs a Duitku merchant account with sandbox access from the user.
4. PLAN phases 10 and 11. Phases 12 and 13 stay optional.

## Known, not fixed

- No screen makes a new donor link; the floating WhatsApp button covers the donation box on a laptop; the tab Kedaluwarsa is empty.
- The starter's Google guide in Pengaturan (`src/features/auth/admin/GoogleGuide.tsx`) still tells the admin to turn on "Pendaftaran publik", which this app hides. Fix on the starter's `main`.

## What the app is

- Team accounts only, core roles shown as **Admin** and **CS** (`roleLabels`). Login by WhatsApp number (`ProjectConfig.username`).
- Sidebar: Beranda (`/app`: waiting donations, proofs to check, published campaigns), Donasi (`/app/donasi`, the queue for every team account), Laporan (`/app/laporan`, with XLSX export), then for administrators Kampanye (`/admin/kampanye`, the workspace with Laporan, Donasi, Cerita & kabar, Formulir donasi, Pengaturan), Pembayaran (`/admin/pembayaran`, bank accounts), and the starter's Pengguna, Pengaturan, Backup.
- Every CS sees every donation and may confirm a transfer; reversing a paid donation is administrator-only (`settlement.ts`). The donation detail has a "Kirim WhatsApp ke donatur" `wa.me` button: a payment reminder while pending, a thank-you with the public `/kuitansi/<invoice>` link once paid. Nothing is sent or recorded.
- Public: listing at `/` (grid only, search, category tabs), campaign page `/k/<slug>` with the donation box (guest checkout, a fixed "Donasi sekarang" bar on mobile), private invoice through its link, public kuitansi, floating WhatsApp button from `donations.csWhatsapp` (settings section "Kontak CS").
- Settings sections: Kontak CS, Halaman kampanye, Identitas & tampilan, Wilayah/zona waktu/mata uang, Keamanan & anti-spam (daily limit, Turnstile), Kuitansi.
- Nobody joins the team by signing up; an administrator makes every account.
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

- Isolated browser-check state: `rm -rf /tmp/donations-ephemeral-state`, then `bunx vite --config vite.ephemeral.ts --port 5193`, then `bun run seed -- --url http://localhost:5193 --yes`. Never seed or reset the shared `.wrangler/state` (the user tests there).
- `bun run seed` makes the admin (named "Admin Donasi"), two CS accounts (`6281200000002`, `6281200000003`), three bank accounts, categories, 15 campaigns (all eight variants, IDR and MYR, every lifecycle state) and about 90 guest checkouts that are left pending, reported, given a proof, confirmed or reversed. Every donation is dated today: no API accepts a past date since imports went away.
- chrome-devtools-axi: `resize` does not change the viewport; use `emulate --viewport "1440x900x1"`. `screenshot` may print BROWSER_ERROR and still save the file. Element refs go stale after every action: re-snapshot before each click. Logging in through the form is fiddly; `eval` a `fetch('/api/auth/login', …)` instead.
- Form editor (`admin/FormEditor.tsx`): the preview sits beside the editor and is sticky once the section itself is at least 48rem wide (container query `@3xl`, reached by a 1440px window); narrower, the "Pratinjau" button opens it in a sheet.
- The QR (`uqr`) and Excel (`write-excel-file`) writers are dependencies with exact versions, each a chunk loaded only when used.
- Job tests: the object's real alarm fires during a test when work is due now, so tests enqueue in the future and run `runJobs` with a clock an hour ahead.
- Known, not fixed: the days-left note (`daysLeft` in `public/Listing.tsx`) and the default date of a campaign update (`content.ts`) take "today" from the UTC date, so between 00:00 and 07:00 WIB they are a day behind.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Financial snapshots survive account deletion. Provider callbacks and manual confirmations will share one idempotent settlement; real duplicate receipts are kept, not discarded. Donor proofs and reports never settle a gift; the settlement function is the only writer of money events. No code path sends to a donor before phase 12. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.
