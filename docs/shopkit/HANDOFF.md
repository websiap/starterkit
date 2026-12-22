# Shopkit handoff

## Status (2026-12-22)

Branch `usecase/shopkit`, synced with `origin/main` at `19f3718`. Everything up to the merge `567c7f2` is on
`origin/usecase/shopkit`, including the admin UX ported from `websiap-nicostore` and the product variations toggle
(on by default). The change below comes in the same commit as this file.

- **Product lists are cached.** `/produk`, `/kategori/:slug`, and `/katalog/:slug` scanned every product on each visit
  (about 2,500 rows for `/produk` with 500 products, so about 2,000 visits a day would use up the Free Plan's 5M rows).
  `storefront.ts` now keeps them in Durable Object memory (`cache.ts`): lists by category, sort, and page; a catalog's
  cards whole, shared with the home page. Searches (`?q=`) are not cached, on purpose. These pages also send the same
  `Cache-Control` as the home page, so a browser may show a list up to a minute old, or older once while it refreshes.
  Tests: `storefront-cache.test.ts`.

- **The storefront's mobile layout is checked** in Chromium at 320 and 360 px, from the product list to a placed order
  (bundle pages and a real iPhone are not). Fixed: the bottom bars covered the footer's links, the buy bar was wider
  than a 320 px screen, cart prices were not aligned right, and fields had text under 16px, which makes iOS zoom. The
  rules are in `site/site.css` (`.buy-bar`, `.cart-bar`).

Phases 0 to 10, Phase 12, and step 13 (Pre Order, paid in full) of [PLAN.md](PLAN.md) are done; its log says what each
step built and where. Phase 11 (Import from Berdu) is put off by the user. There is no release tag yet, and no
`src/project/installer.json` (needed for the installer catalog).

`check`, `init-project --check`, and `test` are green (118 files, 934 passed, 8 skipped).

## Next

1. Duitku's callback, on a deployed Worker (it cannot reach localhost). The rest is proven against the real sandbox
   (2026-12-22, a digital order of Rp15.000): Uji Koneksi, opening the payment page, and the order becoming Terbayar
   with its download shown after the buyer paid and came back. The keys are only in that computer's local database;
   enter them again in Pengaturan aplikasi after a deploy.
2. First release, `shopkit/v0.1.0`, when the user asks (skill `websiap-release`).
3. Then let the user pick: Phase 11, courier rates from a provider, Pre Order follow-ups (the estimate on printed
   invoices and packing slips, DP, or a list/campaign PO; research in `research/berdu-notes.md`, "Pre Order"), or
   another item from "Later" in PLAN.md. Still undecided from `websiap-nicostore`: a single-page adaptive product form,
   a generic Indonesian `docs` plugin, and an Indonesian `scripts/seed.ts`.

Known, left as is:

- Every order clears the storefront cache (stock may have changed), so a busy store rebuilds it often. With 500 products
  and 5,000 orders: home 6,000 rows when not cached, the staff order list 5,000 to 10,000 rows per view, a 30-day sales
  report 35,000.
- Two simultaneous Bayar Sekarang clicks can open two Duitku pages; paying online after reporting a transfer marks the
  pending report accepted.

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

- A new `/api/admin/shopkit` route needs a rule in `permissions.ts`; without one, limited staff are refused.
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
