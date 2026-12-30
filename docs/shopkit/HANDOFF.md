# Shopkit handoff

## Status (2026-12-31)

Branch `usecase/shopkit`. Released: `shopkit/v0.1.0` (`cc30da1d86`), `shopkit/v0.1.1` (`1a49621359`), and `shopkit/v0.2.0` (`7d02cbc37b`: Paket A
and the starter up to `38c03d5139`; the tag is on origin and its Release workflow succeeded on 2026-12-30). Phases 0 to 10, 12, 14 (PO List), step 13 (Pre Order,
paid in full), and Phase 15 steps 15a to 15i (Paket A) of [PLAN.md](PLAN.md) are done; its log says what each step built and where.
Phase 11 (Import from Berdu) is put off by the user.

**Paket B (points and rewards, customer balance, affiliates) is approved, not built**: SPEC.md "Paket B" (approved by the user on 2026-12-31, no open
questions), PLAN.md Phase 16 (14 steps in three stages), and `phases/F16-paket-b.md` with what a worker needs for 16a and 16b. No code or
migration of it exists yet.

`src/project/installer.json` does not mention Paket A's features yet.

Last run (2026-12-30): `bun run check` passes; `bun run init-project --check` passes; full test run (`--maxWorkers=2`):
144 files passed, 1,179 passed, 8 skipped, 0 failed.
Seen in Chromium at 1280 and 360 px, on a throwaway copy: a guest writes, changes, and deletes a review on the invoice page; stars on
cards and the product page; staff hide with a reason, reply, and show again; the menus of limited staff accounts; the feature off;
tracking from the product page to one Purchase, with made-up ids and nothing sent (PLAN's log, 15g and 15h);
Apps > Google Merchant, and a product page opened from a feed link.
Two test shards at once need `--maxWorkers=3` each; with the default they overload an 8-core computer and time out.
Not checked: real ids at Meta, TikTok, and Google (15j; their test views show what arrives); Google, Meta, or TikTok reading the feed (only
that it is well-formed XML with Google's fields); the feed's CPU time on Cloudflare (numbers and fallback in PLAN's log, 15i); Google reading the product's structured data, the "Order Dikirim" email arriving with its link, a real resi, and a search
engine reading the sitemap of a deployed store (all need a deployed store).

Tracking (Apps > Pelacakan) does nothing until an id is filled in. Its tag libraries read more than they are told, so a page that shows
or takes a buyer's data never says `tags: true` (SPEC "Pelacakan"). To check it in a browser without sending anything: download
fbevents.js, events.js (and the `static/` files it asks for), and gtag/js once, answer every request that is not to the store yourself,
and start Chromium with `--host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE localhost"`: requests made while a page closes are not intercepted.

Rating & Review is off by default (Pengaturan > General, Fitur). So is the feed (Apps > Google Merchant); its address holds a token, so
never paste a real one in a log, a commit, or a report. A price on the product page and in the feed come from one function (`offerOf`, `feed.ts`).

**Lacak, which couriers are proved** (each courier's own site, opened on 2026-12-27 with the made-up number CONTOH0012345678, desktop and
phone; nobody tried a real resi, so no page with a real status was seen):

- The number in the address works: J&T, AnterAja, Pos Indonesia, TIKI, Ninja, Lion Parcel, SPX, ID Express.
  TIKI was seen on desktop only: its site refuses a headless browser (403), which the phone check used.
- Only the tracking page, number copied: JNE (form with Turnstile), SiCepat (ignores the address), Wahana (captcha).

Never seen in the browser: emails arriving, "Catat tindakan", paying a PO order online, bundle pages on a phone, a real iPhone.

## Next

1. **Paket B, PLAN.md Phase 16, step 16a**, once the user gives the go (they may give it to another worker). Read SPEC.md "Paket B" up to the
   end of Stage 1, then `phases/F16-paket-b.md`. First action: write the random-sequence test (TC-31) and watch it fail. The next migration
   is `shopkit_0043`.
2. **PLAN.md, Phase 15, step 15j** (proof outside the tests), once the user says to go on: it needs the user's accounts at Google, Meta,
   and TikTok, and an explicit go for a deploy.
3. Berdu's trial store is deleted around 2027-01-01. Anything else worth reading there must be read before.
4. The installer's page for Shopkit (`docs/installer/content/shopkit.md`, another branch) needs changes for 0.1.1: the region list
   is fetched "otomatis, sekali, saat Home toko baru dibuka", and three points of "What does not work yet" are gone.
5. Duitku's callback, on a deployed Worker (it cannot reach localhost). The rest is proven against the real sandbox
   (2026-12-22). The keys are only in one computer's local database; enter them again in Pengaturan aplikasi after a deploy.
6. After Paket B, the user wants partner tiers. Otherwise to pick: Phase 11, courier rates from a provider, Pre Order follow-ups (the estimate on printed
   invoices and packing slips, or DP; research in `research/berdu-notes.md`, "Pre Order"), or another item from "Later" in
   PLAN.md. Still undecided from `websiap-nicostore`: a single-page adaptive product form, a generic Indonesian `docs`
   plugin, and an Indonesian `scripts/seed.ts`.

Known, left as is:

- Every order clears the storefront cache (stock may have changed), so a busy store rebuilds it often. With 500 products
  and 5,000 orders: home 6,000 rows when not cached, the staff order list 5,000 to 10,000 rows per view, a 30-day sales
  report 35,000.
- An order with status Refund Ditolak cannot be packed or sent (`shippingAction` allows Terbayar and Bayar di Tempat only). Staff can get
  around it with Refund Order and then Batalkan Refund. Found on 2026-12-31 by reading the code; not decided by the user.
- Two simultaneous Bayar Sekarang clicks can open two Duitku pages; paying online after reporting a transfer marks the
  pending report accepted.
- A manual sync to a new region version deletes and writes everything again (estimated 60,000 to 80,000 rows written, near the Free Plan's
  100,000 a day). `GET regions` (Pengaturan > Pengiriman and General) counts all regions: about 19,000 rows read per view.
- Admin pages still say digital products go "lewat email" while mail is off (`DigitalFields`, `ProductForm`, the reseller approve
  dialog). Staff who fill in the shipping cost afterwards must tell the buyer themselves: no email exists for it.
- A store that saved its reseller form before 0.1.1 keeps the old intro, which promises an email (the release notes say so).

## Decisions from the user (2026-12-12)

Manual courier rates first (no provider API), bank transfer only (no gateway; Duitku added 2026-12-13), physical products only (no digital
delivery yet), every staff admin has full access (until limited in Hak Akses, since 2026-12-13).

Region data (2026-12-12): the source is cahyadsn's data (github.com/cahyadsn/wilayah for names and
github.com/cahyadsn/wilayah_kodepos for postal codes, both MIT, Kepmendagri No 300.2.2-2138 Tahun 2025; checked:
every village has a postal code, about 1.6 per kecamatan). It is served by the `usecase/wilayah` app, not bundled
here. Shopkit never calls that API at checkout: it keeps a local copy at kecamatan level with postal codes (about
7,800 regions), refreshed from the API by a sync button in admin; address search and per-kecamatan rates run on that
copy, and orders store full region names so code changes cannot break them.

## Good to know

- A throwaway store for browser checks: copy the files of `git ls-files` and `node_modules` to a temporary folder and run `dev` there
  on a free port; it starts with its own empty data (or copy `.wrangler/state` and `.dev.vars` too, and delete the copy afterwards). Playwright's Chromium is in `~/.cache/ms-playwright` (macOS:
  `~/Library/Caches/ms-playwright`); install `playwright-core` in a temporary folder and pass `executablePath`.
- PO List sample data (2026-12-22, the WSL computer): `shopkit.poList` on, group Gold, periods "Seri Kisah Nabi,
  cetakan 3" (shown in the store), "Uji tindak lanjut" "Uji email", and "Laporan uji" (from browser checks), and "Uji variasi dan kuota kecil" (payment open, order 261222000004 for 5 of 12 unpaid), reseller Toko Buku Al Hikmah
  (alhikmah@example.com / Agen-Rahasia-1).
- A new `/api/admin/shopkit` route needs a rule in `permissions.ts`; without one, limited staff are refused.
- Product lists are cached in Durable Object memory (`cache.ts`); searches are not, and pages may be a minute old.
- Review writes change the stars on cached cards (`refreshStars` in `cache.ts`); a new place that shows cards must be in that list.
- The sitemap and the feed have their own cache that orders do not clear: `NON_DISCOVERY_WRITES` in `cache.ts`. A new menu needs its
  group and place in `src/project/config.ts` too.
- A new write that changes orders or stock outside a `write(...)` method (the alarm, `steps`) must call
  `invalidateStorefrontCache` itself: `afterWrite` does not run for it.
- The "local data" notes below describe the computer they were made on (macOS); another computer starts with its own.
- That local data also holds: staff account `kasir` (limited), pages Tentang Kami, Cara Order, and Khusus Agen, bundle
  Paket Outfit Santai, digital product Ebook Resep Nusantara (paid order TB-261213000008), customer Dewi Lestari
  (dewi.reseller@example.com / Dewi-Reseller-2026, group Agen), open reseller signup, one Checkout Tertinggal (Rina
  Wati), and TB-261213000009, an unpaid online order made with a fake Duitku key. Mail is off (no SMTP), so nothing is sent.
- Dev server for this worktree: usually `bun run dev --port 5175 --strictPort`; on 2026-12-14 the user ran it on 5173.
  Other worktrees use the same ports: check which one listens (`lsof -nP -iTCP:<port> -sTCP:LISTEN`, then the
  process's cwd) before a browser check.
  Local account `admin` / `Password123!@#`; local store name "Toko Berkah" with an address and prefix `TB-`.
- `tests/backup-lock.test.ts` (from main) sometimes times out in a full `bun run test` under load; it passes alone
  (under 1 s) and on a rerun. Rerun before suspecting a lock bug.
- Berdu trial store used for research: berkah.berdu.pw (the user's trial login; dummy data was created there, listed
  at the end of `research/berdu-notes.md`). Berdu's import sample files were downloaded to a session scratchpad only;
  their columns are written in SPEC.md ("Import and export").
- `usecase/donations` uses wilayah.id through a cached Worker proxy (`src/features/donations/region.ts`); wilayah.id
  sends no CORS headers. The wilayah app is meant to offer a compatible shape.
- Nothing on `main` or other branches provides Indonesian region data, courier rates, carts, or customer accounts.
  For Paket A: reviews, consent bar, Meta and GA4 (`usecase/kioslink`), TikTok tag (`usecase/donations`, commit `d3d878b177`,
  no longer in its tree), sitemap (`usecase/urunjawab`, `usecase/blog`).
  Reusable: R2 media (`usecase/event` `src/features/event/media.ts`, `app/image.ts` for browser resize), Duitku
  (`usecase/event`, `usecase/infaqlink`, `usecase/donations`), QRIS matching (`usecase/qris-bridge`), email (`mail`
  plugin on `main`), password and attempt helpers (`src/features/auth/server.ts`).
- Local data is synced to region version 20260213-2cd4808e; store address: Karang Pilang, Kota Surabaya, 60222;
  courier "Kurir Toko" (all Indonesia 30.000/kg, Jawa Timur 15.000/kg, Kota Surabaya flat 10.000); Ambil di Toko on;
  order TB-261213000001 (Kaos L/Putih + 2 Topi, Kurir Toko, transfer, kode unik 130), reported
  (Menunggu Konfirmasi, proof image); TB-261213000002 cancelled; TB-261213000001 confirmed (Terbayar), shipped in two parts (JNE REG resi JNE0012345678/9), Semua Sampai; TB-261213000003 (Dewi) expired; TB-261213000004 (Rina) edited (2 Topi + Kaos M/Hitam), unpaid; TB-261213000005 by customer account wati@example.com (password Rahasia-Toko-123, local only); Budi now Bisa Login (password Budi-Rahasia-1, local only) and in reseller group Agen (Topi at Rp38.000 for Agen); discounts Buka Toko (coupon BUKA10, 10% max Rp20.000, min Rp50.000) and Gratis Ongkir (automatic, min Rp100.000); TB-261213000006 (guest Rina, 3 Tote Bag) used both, then paid and refunded (Rp94.611); TB-261213000001 returned 1 Topi (JNE-RTR-001), Retur Diterima with stock back; TB-261213000007 set from draft DR26121301 (Budi, 2 Topi at the normal Rp45.000: made before drafts used reseller prices);
  payment: BCA and Mandiri accounts, kode unik add up to 500, Bayar di Tempat on;
  dummy products Topi Baseball Bordir (harga coret), Tote Bag Kanvas (grosir ≥10), Jaket Hoodie Fleece (stok 0).
  Pre Order is on locally; Tote Bag Kanvas is a 14-day pre-order; order TB-261214000001 (Uji Pre Order, Tote + Topi,
  paid 14 Dec 2026, ready 28 Dec) is the browser check's.
- The wilayah app (`usecase/wilayah`, release wilayah/v0.1.0): export `/api/v1/export/districts.json`, version
  `/api/v1/version.json`, details in its `docs/wilayah/SPEC.md` ("Files"). Its search endpoint is rate limited; sync
  uses the export only.
- Local data has one product "Kaos Polos Katun" (P-30JdI, 2×2 variations) category "Atasan", and two catalogs.
- Tailwind in dev does not see classes from files created while the server runs: restart the dev server.
- `bun run test` logs about 14 "uncaught exception" stacks from shopkit RPCs: `tests/backup-lock.test.ts` calls every
  method without arguments on purpose. Under load, a few starter tests can time out at 5 s; rerun those files.
- ego-browser cannot resize the viewport; for mobile checks use Playwright's Chromium, installed outside the repository.
- zsh: in `git show "${B}:path"` keep the braces; `$B:s...` is read as a zsh modifier.
