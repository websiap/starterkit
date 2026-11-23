# Fundraising handoff

## Current state

Branch `usecase/donations` (worktree `fullstack-hono-react-cf-donations`). On 2026-11-23 the user cut the scope down to **campaigns, donations and payments**, like `usecase/event`: no migration from DonasiAja, donors have no accounts, the eight form variants stay and were tidied. SPEC's "Scope" section is the authority; DESIGN, PLAN and INVENTORY carry a banner saying so, and their older sections describe removed features as history.

The scope reset is committed (`ae84773` and after). On 2026-11-23 the public pages were also reworked against amalsholeh.com as the UX benchmark (user request), committed in `81402d0` and after; nothing is pushed yet. `bun run check`, `bun run test` (56 files; two starter tests sometimes time out under full-suite load and pass alone) and `init-project --check` pass.

Public UI rework (2026-11-23):

- Listing `/`: search bar at the top (the site name is a visually hidden H1), a "Pilihan" strip of featured campaigns (scrolls sideways, only on the unfiltered first page), then "Kampanye berjalan" with category chips. On phones (<640px) the cards lie flat (cover left, text right) and the frame is tighter (`--shell-pad` 16px, 60px header).
- New campaign flag `featured` (migration `donations_0026_featured`, checkbox "Jadikan kampanye pilihan" in the workspace's Pengaturan; only shows while the campaign is also listed). The seed features three campaigns.
- Campaign page: the banner bleeds to the edge on phones with one "Bagikan" button in its corner (native share sheet where available, else a `<details>` menu), a tighter "Dana terkumpul" card with a "Donasi sekarang" button (phones).
- Donation box (`public/donate.ts`) is stepped: Pilih nominal → Pilih rekening tujuan (only with more than one bank; the choice is sent as `bankAccountId`) → Data Anda (recap with "Ubah"). Below 1000px it is a full-screen sheet opened by `#donate` (the back button closes it); on wide screens it stays in the aside. Preset buttons show full amounts (also in the editor preview).
- Preset amounts (preset-card) sit in two columns; "Sering dipilih" is a small accent badge on the button's top edge.
- Accent colour is free: `donations.themeColor` is a hex text setting (Identitas & tampilan); the old names `green`/`blue`/`teal`/`amber` still read. `features/donations/accent.ts` turns it into `--accent`, `--accent-ink` (dark text on a light fill) and `--accent-text` (darkened until 4.5:1 on white) on `.public-shell`; `public.css` derives every tint with `color-mix()`. A real colour-picker setting type is in `main`'s `docs/BACKLOG.md` (committed on `main` locally as `48deeca`, not pushed).
- The editor's preview (`admin/form-view.tsx`, moved from the feature root on 2026-11-23) matches the public preset grid and is drawn at 85% in the side column. It had to move: `src/ui/style.css` makes Tailwind scan only `features/*/{app,admin,routes/app,routes/admin}`, so classes used only in a root-level `.tsx` were never generated.
- Fixed a regression from `52b50f3`: the box ignored typed amounts ("Nominal lain", bebas), qurban/fitrah names and zakat inputs (the `data-in`/`data-name` input handler had been dropped).

What the app is now:

- Team accounts only, core roles shown as **Admin** and **CS** (`roleLabels`). Login by WhatsApp number (`ProjectConfig.username`).
- Sidebar: Beranda (`/app`: waiting donations, proofs to check, published campaigns), Donasi (`/app/donasi`, the queue for every team account), Laporan (`/app/laporan`, with XLSX export), then for administrators Kampanye (`/admin/kampanye`, the workspace with Laporan, Donasi, Cerita & kabar, Formulir donasi, Pengaturan), Pembayaran (`/admin/pembayaran`, bank accounts), and the starter's Pengguna, Pengaturan, Backup.
- Every CS sees every donation and may confirm a transfer; reversing a paid donation is administrator-only (`settlement.ts`). The donation detail has a "Kirim WhatsApp ke donatur" `wa.me` button: a payment reminder while pending, a thank-you with the public `/kuitansi/<invoice>` link once paid. Nothing is sent or recorded.
- Public: listing at `/` (grid only, search, category tabs), campaign page `/k/<slug>` with the donation box (guest checkout, a fixed "Donasi sekarang" bar on mobile), private invoice through its link, public kuitansi, floating WhatsApp button from `donations.csWhatsapp` (settings section "Kontak CS").
- Settings sections: Kontak CS, Halaman kampanye, Identitas & tampilan, Wilayah/zona waktu/mata uang, Keamanan & anti-spam (daily limit, Turnstile), Kuitansi.
- Jobs: only `unique-allocation.release` and `asset.cleanup` remain in `JOB_KINDS`.

Removed (code, routes, pages, settings, tests): signup/profile/bank, identity and number verification, the CS reset, CS staff flags and per-campaign assignment, contacts and groups, follow-up tasks/stages/schedules, the job operator page, imports, embeds and listings, social proof, CTA modes and external button, tracking pixels and CAPI, IP/number lists, the zakat calculator embed. Migration `donations_0025_scope` drops their tables and deletes queued jobs of removed kinds; `donations_parties` stays because donations and assets reference it (no new rows).

**The shared dev state already runs `donations_0025_scope`**: the user's `bun run dev` (vite on port 5174, this worktree) hot-reloaded the new code during the session. Its data survived (2,635 donations, 15 campaigns, 8 accounts); the removed features' tables are gone. Two consequences: going back to a commit before the reset makes the Worker refuse to start on that state (unknown migration), and the old donor/member accounts in it (`6281200000003` and others) are now CS with access to every donation — deactivate the ones that are not team members on the Pengguna page.

## Next

1. The shared dev state applies `donations_0026_featured` on the next `bun run dev`. Push when the user asks.
2. Duitku (PLAN phase 4), modelled on `usecase/event` (`src/features/event/duitku.ts`, `payments.ts`, the webhook route). Needs a Duitku merchant account with sandbox access from the user.
3. Then PLAN phases 10 and 11 (backup/restore rehearsal, release acceptance). Phase 12 (automated messages) and 13 (other gateways) stay optional.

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
- Browser-only packages load from esm.sh with the exact version in the URL (`write-excel-file`, `qrcode`), never from `bun.lock`.
- Job tests: the object's real alarm fires during a test when work is due now, so tests enqueue in the future and run `runJobs` with a clock an hour ahead.
- Known, not fixed: the days-left note (`daysLeft` in `public/Listing.tsx`) and the default date of a campaign update (`content.ts`) take "today" from the UTC date, so between 00:00 and 07:00 WIB they are a day behind.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Financial snapshots survive account deletion. Provider callbacks and manual confirmations will share one idempotent settlement; real duplicate receipts are kept, not discarded. Donor proofs and reports never settle a gift; the settlement function is the only writer of money events. No code path sends to a donor before phase 12. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.
