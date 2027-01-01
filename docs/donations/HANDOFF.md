# RuangDerma handoff

RuangDerma ("Donasi" until 0.2.2) is the app of `usecase/donations`, worktree `../websiap-starterkit-donations`.

## Where the work stands (2027-01-01)

Version **0.2.6 is prepared locally** (not tagged or pushed yet), on starter `main` `0c7c0a8823`. Latest released version on origin is `donations/v0.2.5`.

Prepared for 0.2.6:

- **Collected amount in the admin campaign list**:
  - `src/features/donations/contract.ts`: added `collected: string` to `CampaignRow` (canonical decimal string in the campaign's currency, `"0"` / `"0.00"` when none).
  - `src/features/donations/campaigns.ts`: added shared `collectedSql(campaignId)` helper (`CAST((SELECT sum(payable) FROM donations_donations WHERE campaign_id = ... AND status = 'paid') AS TEXT)`) reused by `ROW_COLUMNS` (for `listCampaigns` and `detailOf`), `publicList`, and `publicCampaign`. Uses the existing `donations_donations_campaign` index and runs only for the shown page rows. Includes trashed paid donations to match the public campaign page.
  - `src/features/donations/admin/Kampanye.tsx`: added `Terkumpul` column (table) and `Terkumpul` block (mobile card) showing the formatted amount, real percentage (unclamped above 100%), and a thin progress bar capped at 100% when the campaign has a target; amount only when there is no target; fits at 1280 px and 360 px with no horizontal scroll.
  - Access stays admin-only (`adminActor` on `/api/admin/kampanye`); no new migrations or dependencies.
- **Release notes**: `## 0.2.6` added at the top of `src/project/release-notes.md`.

## Next

1. Review and tag `donations/v0.2.6` when ready.
2. Decide whether the public campaign page (and admin list) should exclude `trashed_at IS NOT NULL` donations from `collected` (currently both include them; `reports.ts` excludes them).
3. Check whether `admin/Pembayaran.tsx` needs wrapping/compact layout on 1280 px when bank names and account holders are very long (currently the `Hapus` button scrolls inside the card at 1280 px).
4. Duitku (PLAN phase 4), modelled on `usecase/event`. Needs a Duitku merchant account with sandbox access from the user.
5. PLAN phases 10 and 11. Phases 12 and 13 stay optional.

## Known, not fixed

- No screen makes a new donor link; the floating WhatsApp button covers the donation box on a laptop; the tab Kedaluwarsa is empty.
- Days-left note (`daysLeft` in `public/Listing.tsx`) and the default date of a campaign update (`content.ts`) take "today" from the UTC date, so between 00:00 and 07:00 WIB they are a day behind.
- `admin/Kampanye.tsx` defaults sort to `-updated_at`, which is not a `sortable` column, so the mobile sort dropdown displays the disabled `Urutkan…` placeholder until the user picks a sortable column.
- `admin/Pembayaran.tsx` table can scroll horizontally inside its card at 1280 px when bank names, account numbers, and holders are all unusually long, hiding `Hapus` until scrolled.
- `reports.ts` sums `principal` (excluding unique codes and `trashed_at IS NOT NULL`), while `campaigns.ts` sums `payable` (including unique codes and trashed paid donations).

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
- Isolated browser-check state: `rm -rf /tmp/donations-ephemeral-state`, then `AUTH_PEPPER=... SETTINGS_KEY=... bunx vite --config vite.ephemeral.ts --port 5241 --strictPort`, then `bun run seed -- --url http://localhost:5241 --yes`. Never seed or reset the shared `.wrangler/state` (the user tests there).
- `bun run seed` makes the admin (named "Admin Donasi"), two CS accounts (`6281200000002`, `6281200000003`), three bank accounts, categories, 15 campaigns (all eight variants, IDR and MYR, every lifecycle state) and about 90 guest checkouts that are left pending, reported, given a proof, confirmed or reversed. Every donation is dated today: no API accepts a past date since imports went away.
- Form editor (`admin/FormEditor.tsx`): the preview sits beside the editor and is sticky once the section itself is at least 48rem wide (container query `@3xl`, reached by a 1440px window); narrower, the "Pratinjau" button opens it in a sheet.
- The QR (`uqr`) and Excel (`write-excel-file`) writers are dependencies with exact versions, each a chunk loaded only when used.
- Job tests: the object's real alarm fires during a test when work is due now, so tests enqueue in the future and run `runJobs` with a clock an hour ahead.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Financial snapshots survive account deletion. Provider callbacks and manual confirmations will share one idempotent settlement; real duplicate receipts are kept, not discarded. Donor proofs and reports never settle a gift; the settlement function is the only writer of money events. No code path sends to a donor before phase 12. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.
