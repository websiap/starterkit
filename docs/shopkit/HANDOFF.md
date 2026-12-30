# Shopkit handoff

## Where the work stands (2026-12-31)

Branch `usecase/shopkit` (this worktree: `/Users/fadlee/Projects/websiap-starterkit-shopkit`). Released: `shopkit/v0.1.0` (`cc30da1d86`),
`shopkit/v0.1.1` (`1a49621359`), and `shopkit/v0.2.0` (`7d02cbc37b`: Paket A and the starter up to `38c03d5139`; tag on origin, Release
workflow succeeded 2026-12-30). Phases 0 to 10, 12, 14 (PO List), step 13 (Pre Order, paid in full), and Phase 15 steps 15a to 15i (Paket A)
of [PLAN.md](PLAN.md) are done; Phase 11 (Import from Berdu) is put off by the user.

**Paket B (Phase 16, approved 2026-12-31)**: steps **16a** (`56b75ec283`, turnover base + `settleOrder`) and **16b** (`caca8cdabf`, review
fixes A–G at `9df7110b3b`, decision 19 at `eedcf8b866`, and the rate-job-while-off fix + 6-seed fuzz test in this commit) are committed locally
(not pushed); Refund Ditolak (`refund_rejected`) can now be packed/sent (`335caa3819`) and is treated like Terbayar for digital products and
Berhasil/Selesai tabs (`eedcf8b866`). No rewards (16c), routes/UI (16d), balance, or affiliate code exists yet. `src/project/installer.json` does
not mention Paket A's features yet.

Last run (2026-12-31): `bun run check` pass; `bun run init-project --check` pass; sharded tests (`--maxWorkers=3`): shard 1/2 **73 files passed,
573 passed, 7 skipped** (181.58 s, including all 26 tests in `points.test.ts`), shard 2/2 **72 passed, 1 timed out** (`turnover.test.ts` TC-31 at
5000 ms under 6-worker load; **640 passed, 1 skipped** in 184.14 s), immediate rerun of `turnover.test.ts` alone **5 passed** (1.13 s; TC-31 in
594 ms) -> **146 files, 1,214 passed, 8 skipped**. One-shot 65-seed fuzz sweep (`7000 + i * 131` for `i = 1..64` plus `2026123102`): 0 invariant
failures (64/65 passed everything; `seed=9358` passed all 180 invariant steps and stopped at 2028-01-07 before the Feb 1 clock assertion).
`settleOrder` row cost on one paid order: points off = 7 read / 2 written, points on (`when: 'paid'`) = 23 read / 5 written. Two test shards at
once need `--maxWorkers=3` each; with the default they overload an 8-core computer and time out.

Seen in Chromium at 1280 and 360 px on a throwaway copy (Paket A): a guest writes, changes, and deletes a review on the invoice page; stars on
cards and the product page; staff hide with a reason, reply, and show again; menus of limited staff accounts; feature off; tracking from the
product page to one Purchase with made-up ids and nothing sent (PLAN's log, 15g and 15h); Apps > Google Merchant; and a product page opened
from a feed link.

Not checked: real ids at Meta, TikTok, and Google (15j; their test views show what arrives); Google, Meta, or TikTok reading the feed (only
well-formed XML with Google's fields); feed CPU time on Cloudflare (numbers and fallback in PLAN's log, 15i); Google reading the product's
structured data; the "Order Dikirim" email arriving with its link; a real resi; a search engine reading the sitemap of a deployed store (all
need a deployed store); browser checks on 16a (no UI changes).

Never seen in the browser: emails arriving, "Catat tindakan", paying a PO order online, bundle pages on a phone, a real iPhone.

## Next

1. **Paket B, PLAN.md Phase 16, step 16c** (Rewards, server side: catalog, windows, redemptions, emails, limits, migration `shopkit_0045`).
   Read SPEC.md "Paket B" Stage 1 (Hadiah, Jadwal, Redeeming, Emails) and [phases/F16-paket-b.md](phases/F16-paket-b.md). First action: design
   and write failing tests for TC-39, TC-40, and TC-41 before implementing. Note: `shopkitOrderShippingAction`, `shopkitRequestRefund`,
   `shopkitSavePointSettings`, and `shopkitAdjustPoints` in `plugin.ts` are now wrapped in `expiry.rescheduled`.
2. **PLAN.md, Phase 15, step 15j** (proof outside the tests), once the user gives accounts at Google, Meta, and TikTok and an explicit go
   for a deploy.
3. Berdu's trial store is deleted around 2027-01-01. Anything else worth reading there must be read before.
4. The installer's page for Shopkit (`docs/installer/content/shopkit.md`, another branch) needs changes for 0.1.1: the region list is fetched
   "otomatis, sekali, saat Home toko baru dibuka", and three points of "What does not work yet" are gone.
5. Duitku's callback, on a deployed Worker (it cannot reach localhost). The rest is proven against the real sandbox (2026-12-22). The keys are
   only in one computer's local database; enter them again in Pengaturan aplikasi after a deploy.
6. After Paket B, the user wants partner tiers. Otherwise to pick: Phase 11, courier rates from a provider, Pre Order follow-ups (the estimate
   on printed invoices and packing slips, or DP; research in `research/berdu-notes.md`, "Pre Order"), or another item from "Later" in PLAN.md.
   Still undecided from `websiap-nicostore`: a single-page adaptive product form, a generic Indonesian `docs` plugin, and an Indonesian
   `scripts/seed.ts`.

## Known, left as is

- Every order clears the storefront cache (stock may have changed), so a busy store rebuilds it often. With 500 products and 5,000 orders:
  home 6,000 rows when not cached, staff order list 5,000 to 10,000 rows per view, 30-day sales report 35,000.
- Two simultaneous Bayar Sekarang clicks can open two Duitku pages; paying online after reporting a transfer marks the pending report accepted.
- A manual sync to a new region version deletes and writes everything again (estimated 60,000 to 80,000 rows written, near the Free Plan's
  100,000 a day). `GET regions` (Pengaturan > Pengiriman and General) counts all regions: about 19,000 rows read per view.
- Admin pages still say digital products go "lewat email" while mail is off (`DigitalFields`, `ProductForm`, reseller approve dialog). Staff
  who fill in the shipping cost afterwards must tell the buyer themselves: no email exists for it.
- A store that saved its reseller form before 0.1.1 keeps the old intro, which promises an email (the release notes say so).

## Decisions from the user (2026-12-12)

Manual courier rates first (no provider API), bank transfer only (no gateway; Duitku added 2026-12-13), physical products only (digital added
later), every staff admin has full access (until limited in Hak Akses, since 2026-12-13).

Region data (2026-12-12): source is cahyadsn's data (github.com/cahyadsn/wilayah for names and github.com/cahyadsn/wilayah_kodepos for postal
codes, both MIT, Kepmendagri No 300.2.2-2138 Tahun 2025; checked: every village has a postal code, about 1.6 per kecamatan). Served by the
`usecase/wilayah` app, not bundled here. Shopkit never calls that API at checkout: it keeps a local copy at kecamatan level with postal
codes (about 7,800 regions), refreshed by a sync button in admin; address search and per-kecamatan rates run on that copy, and orders store
full region names so code changes cannot break them.

## What exists

- Single plugin `src/features/shopkit/` (tables `shopkit_*`, migrations `shopkit_0001` to `shopkit_0044`, RPC methods `shopkit*`).
- **Paket B (16a + 16b)**: `turnover.ts` (pure `netOf`, `arrivedDay`, `readyAt`), `settle.ts` (`settleOrder` returning whether it wrote, optional
  `{ countFrom }`; `recount`), `ledger.ts` (sole writer: `amountOf`, `post` with allowlisted table and optional `minAfter`), `points.ts` (periods,
  `settlePoints`, idempotent `closeCustomerPeriod`, `runPointsAlarm`, `pointsDue`, settings, `customerPoints`, `adjustPoints`),
  `turnover.test.ts` (TC-31 extended to points, TC-32, TC-33), `points.test.ts` (TC-34 to TC-38, TC-42), `shopkit_0043_turnover` (no backfill;
  partial index `WHERE earns = 1 AND ready = 0 AND ready_at IS NOT NULL`), `shopkit_0044_points` (`shopkit_point_periods`, `shopkit_point_entries`,
  `shopkit_settle_jobs`), hidden settings `shopkit.arrivalDays` (3–60, default 14), `shopkit.waitDays` (0–60, default 7), `shopkit.points`,
  `pointsFrom`, `pointsFor`, `pointsPer`, `pointsWhen`, `pointsYearly`, `pointsUntil`.
- **Paket A**: reviews (`review.ts`, `reviews.ts`, `site/reviews.tsx`), tracking (`tracking.ts`, `marketing.ts`, `site/tracking.ts`,
  `site/track.ts`, `site/purchase.ts`), Lacak (`tracking-link.ts`), Checkout Links (`checkout-link.ts`), sitemap/robots (`sitemap.ts`,
  `sitemap-copy.ts`), Google Merchant feed (`feed.ts`, `feeds.ts`).
- Rating & Review is off by default (Pengaturan > General, Fitur). So is the feed (Apps > Google Merchant); **its address holds a token, so
  never paste a real one in a log, a commit, or a report**. Price on the product page and in the feed come from one function (`offerOf`, `feed.ts`).
- **Lacak, which couriers are proved** (each courier's own site, opened 2026-12-27 with made-up number `CONTOH0012345678`, desktop and phone;
  no real resi tried, so no page with a real status was seen):
  - Number in address works: J&T, AnterAja, Pos Indonesia, TIKI (desktop only: returns 403 to headless browser used for phone check), Ninja,
    Lion Parcel, SPX, ID Express.
  - Only tracking page, number copied: JNE (form with Turnstile), SiCepat (ignores address), Wahana (captcha).
- **Tests**: `order.sample.ts` (`readyStore`, `BUYER`, `productInput`), `po.sample.ts` (`poShop`, `inMain`, `restored`, `dayOf`, `alarm`),
  `upgrade.test.ts` (`ADDED_IN_0_2_0`, `ADDED_AFTER_0_2_0`, TC-64). Keep adding post-0.2.0 migrations to `ADDED_AFTER_0_2_0`.

## Good to know

- Tracking (Apps > Pelacakan) does nothing until an id is filled in. Its tag libraries read more than they are told, so a page that shows or
  takes a buyer's data never says `tags: true` (SPEC "Pelacakan"). To check it in a browser without sending anything: download `fbevents.js`,
  `events.js` (and the `static/` files it asks for), and `gtag/js` once, answer every non-store request yourself, and start Chromium with
  `--host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE localhost"` (requests made while a page closes are not intercepted).
- Throwaway store for browser checks: copy `git ls-files` and `node_modules` to a temp folder and run `dev` on a free port (or copy
  `.wrangler/state` and `.dev.vars` too, and delete the copy afterwards). Playwright's Chromium is in `~/.cache/ms-playwright` (macOS:
  `~/Library/Caches/ms-playwright`); install `playwright-core` in a temp folder and pass `executablePath`.
- A new `/api/admin/shopkit` route needs a rule in `permissions.ts`; without one, limited staff are refused.
- Product lists are cached in Durable Object memory (`cache.ts`); searches are not, and pages may be a minute old.
- Review writes change the stars on cached cards (`refreshStars` in `cache.ts`); a new place that shows cards must be in that list.
- Sitemap and feed have their own cache that orders do not clear: `NON_DISCOVERY_WRITES` in `cache.ts`. A new menu needs its group and place
  in `src/project/config.ts` too.
- **A new write that changes orders or stock outside a `write(...)` method (the alarm, `steps`) must call `invalidateStorefrontCache` itself:
  `afterWrite` does not run for it.**
- Dev server for this worktree: usually `bun run dev --port 5175 --strictPort`; on 2026-12-14 the user ran it on 5173. Other worktrees use the
  same ports: check `lsof -nP -iTCP:<port> -sTCP:LISTEN` and the process's cwd before a browser check. Local account `admin` / `Password123!@#`;
  store "Toko Berkah", address, prefix `TB-`.
- `tests/backup-lock.test.ts` (from main) sometimes times out in a full `bun run test` under load and logs about 14 intentional "uncaught
  exception" stacks (it calls every shopkit RPC without arguments). Under load a few starter tests can time out at 5 s; rerun those files
  before suspecting a lock bug.
- Berdu trial store used for research: `berkah.berdu.pw` (dummy data listed at the end of `research/berdu-notes.md`). Import sample columns
  are written in SPEC.md ("Import and export"); sample files were downloaded to a session scratchpad only.
- `usecase/donations` uses `wilayah.id` through a cached Worker proxy (`src/features/donations/region.ts`); `wilayah.id` sends no CORS headers.
  The wilayah app (`usecase/wilayah`, release `wilayah/v0.1.0`) is meant to offer a compatible shape: export `/api/v1/export/districts.json`,
  version `/api/v1/version.json`, details in its `docs/wilayah/SPEC.md` ("Files"). Its search endpoint is rate limited; sync uses export only.
- Reusable pieces across branches: nothing on `main` or other branches provides Indonesian region data, courier rates, carts, or customer
  accounts. Paket A references: reviews, consent bar, Meta and GA4 (`usecase/kioslink`), TikTok tag (`usecase/donations`, commit `d3d878b177`,
  no longer in its tree), sitemap (`usecase/urunjawab`, `usecase/blog`). Reusable: R2 media (`usecase/event` `src/features/event/media.ts`,
  `app/image.ts`), Duitku (`usecase/event`, `usecase/infaqlink`, `usecase/donations`), QRIS matching (`usecase/qris-bridge`), `mail` plugin
  (`main`), password and attempt helpers (`src/features/auth/server.ts`).
- Local sample data notes describe the computer they were made on; another computer starts with its own:
  - WSL (2026-12-22): `shopkit.poList` on, group Gold, periods "Seri Kisah Nabi, cetakan 3" (shown in store), "Uji tindak lanjut", "Uji email",
    "Laporan uji", and "Uji variasi dan kuota kecil" (payment open, order `261222000004` for 5 of 12 unpaid), reseller Toko Buku Al Hikmah
    (`alhikmah@example.com` / `Agen-Rahasia-1`).
  - macOS: synced to region version `20260213-2cd4808e`; store address Karang Pilang, Kota Surabaya, 60222; courier "Kurir Toko" (all Indonesia
    30.000/kg, Jawa Timur 15.000/kg, Kota Surabaya flat 10.000); Ambil di Toko on; staff `kasir` (limited); pages Tentang Kami, Cara Order,
    Khusus Agen; bundle Paket Outfit Santai; digital product Ebook Resep Nusantara (paid order `TB-261213000008`); customer Dewi Lestari
    (`dewi.reseller@example.com` / `Dewi-Reseller-2026`, group Agen); open reseller signup; Checkout Tertinggal (Rina Wati); `TB-261213000009`
    (unpaid online order, fake Duitku key); mail off (no SMTP). Orders `TB-261213000001` (Kaos L/Putih + 2 Topi, Kurir Toko, transfer, kode
    unik 130, reported, confirmed Terbayar, shipped in two parts JNE REG `JNE0012345678/9`, Semua Sampai, returned 1 Topi `JNE-RTR-001` Retur
    Diterima with stock back), `TB-261213000002` cancelled, `TB-261213000003` (Dewi) expired, `TB-261213000004` (Rina) edited (2 Topi + Kaos
    M/Hitam, unpaid), `TB-261213000005` (`wati@example.com` / `Rahasia-Toko-123`), `TB-261213000006` (guest Rina, 3 Tote Bag, Buka Toko +
    Gratis Ongkir, paid and refunded Rp94.611), `TB-261213000007` (from draft `DR26121301`, Budi, 2 Topi normal Rp45.000: before drafts used
    reseller prices), `TB-261214000001` (Uji Pre Order, Tote + Topi, paid 14 Dec 2026, ready 28 Dec). Budi Bisa Login
    (`Budi-Rahasia-1`, group Agen, Topi Rp38.000). Discounts Buka Toko (`BUKA10`, 10% max Rp20.000, min Rp50.000) and Gratis Ongkir (automatic,
    min Rp100.000). Payments: BCA/Mandiri, kode unik add up to 500, COD on. Products: Kaos Polos Katun (`P-30JdI`, 2×2 variations, category
    "Atasan") + two catalogs; Topi Baseball Bordir (harga coret); Tote Bag Kanvas (grosir ≥10, 14-day pre-order); Jaket Hoodie Fleece (stok 0).
    Pre Order is on locally.
- Tailwind in dev does not see classes from files created while the server runs: restart the dev server.
- ego-browser cannot resize the viewport; for mobile checks use Playwright's Chromium, installed outside the repository.
- zsh: in `git show "${B}:path"` keep the braces; `$B:s...` is read as a zsh modifier.
