# Shopkit handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-shopkit` on `usecase/shopkit` (synced with `origin/main` at `263e614`).
Everything up to step 13 (Pre Order) is committed and pushed to `origin/usecase/shopkit`. Uncommitted changes port the
admin UX, navigation, access, and test improvements from `websiap-nicostore` (2026-12-20): sticky sidebars, `Lihat Toko`
topbar and product storefront links, `removeGroup` `vary*` reset fix, workflow-grouped sidebar (`Penjualan`,
`Pelanggan`, `Toko`, `Sistem`), store settings moved to `/admin/store/*` (with `/admin/settings` renamed to
`Integrasi & Sistem`, `Template Email`/`Template WhatsApp` moved under Pengaturan, `/admin/product/inventory`,
`/admin/report/stock`, and redirects from all legacy URLs), `Categories` add dialog, `StaffAccess` grouped by sidebar
section, compact `OrderList` (`Tanggal` popover, header check-all, status dropdown, `OrderSheet` quick-view with
Prev/Next & J/K/arrow keys), `CourierSheet` wide side sheet (`?courier=new|<id>`), and full staff access matrix tests.

Phases 0 and 1 of [PLAN.md](PLAN.md) are done, and Phase 2: products with variation groups and ordered
price/stock/weight rules (`pricing.ts`, `product-form.ts`, `products.ts`, migration `shopkit_0002_products`), admin
pages `/admin/product/list`, `/admin/product/new`, `/admin/product/edit/:code`, `/admin/product/category/list`,
`/admin/inventory` (Kelola Stok), `/admin/product/stock/all/all` (Riwayat Stok), Katalog at
`/admin/product/catalog/list` (manual or by conditions, `catalog.ts`, `catalogs.ts`, migration `shopkit_0003_catalogs`); images nothing uses are deleted from
R2 on save and delete. Region data: region data synced from the wilayah app on
Pengaturan > Pengiriman (`/admin/settings/shipping`, `regions.ts`, `region-data.ts`, migration `shopkit_0004_regions`)
and the store address picks a kecamatan (`admin/DistrictPicker.tsx`). Phase 3 is done: custom couriers with rates
per region, weight rounding, Ambil di Toko, and a "Cek ongkir" tool on the same page (`couriers.ts`, `shipping.ts`,
`admin/CourierForm.tsx` at `/admin/settings/shipping/courier/new|edit/:id`). Phase 4 step 1 is done: the storefront
(`/`, `/produk`, `/kategori/:slug`, `/katalog/:slug`, `/produk/:slug`) with the variation picker island
(`site/`, `storefront.ts`, `picker.ts`), and step 2: the cart page `/keranjang` priced by `POST /api/shopkit/cart`
(`cart-pricing.ts`), and step 3: Pengaturan > Pembayaran at `/admin/settings/payment` (`payment.ts`, `payments.ts`).
Step 4: checkout `/checkout` creating orders in one write (`order.ts`, `orders.ts`, migration `shopkit_0007_orders`)
and the invoice page, now with Konfirmasi Pembayaran, Batalkan Pesanan, Minta Refund, and `/konfirmasi` (step 5).
Phase 5 steps 1-4 added the staff order list and detail with Catatan staf, payment, shipping, and stock actions,
order expiry in the alarm, print pages, and Edit Order: Phase 5 is done. Phase 7 is done: discounts (seven types, conditions, coupons and automatic discounts, limits) in admin, checkout, invoice, and order detail. Phase 10 is done (Laporan Penjualan, per-product report, Home figures, CSV/XLSX export); products that orders name are archived instead of deleted. Phase 9 is done (Refund Order, Tolak Refund, Batalkan Refund; Retur Barang and Retur Diterima; draft orders at `/admin/order/draft/list`; Duplikat; Berdu checkout links at `/checkout/new`). Phase 8 is done (scheduled reminders and mail retries in the alarm; Riwayat Email at `/admin/report/email`; Template WhatsApp at `/admin/design/whatsapp` and Kirim WhatsApp on the order detail): template rendering (`templates.ts`) and Template Email sent through the `mail` outbox (`notifications.ts`, `/admin/design/email`). Local mail is off (no SMTP set), so the dev server sends nothing. Phase 6 is done: customers admin, Tamu customers from checkout, storefront accounts at `/akun`, Login Sebagai Pelanggan and staff Ubah Password, reseller groups and prices.
Step 13 (Pre Order, paid in full) is done: a toggle `shopkit.preorder` (off by default) on Pengaturan > General, a per-product estimate (days after payment, or a ready date; `preorder_days`/`preorder_date`, migration `shopkit_0032_preorder`), badges and notes in the store, cart, checkout, invoice and emails, no Bayar di Tempat with a pre-order line, the estimate kept on order items, and for staff the expected ready date, a list badge and filter, and an export column (`preorder.ts`, `preorder.test.ts`). Checked in a browser 2026-12-14.
`check`, `init-project --check`, and `test` are green (117 files, 932 passed, 8 skipped).

## Next

Phase 12 steps 7 (Bundle), 8 (Hak Akses staf), 9 (Halaman Tambahan), and 10 (Pembayaran Online, Duitku) are done. Step 8's starter hooks
(`adminAccess`, `navVisible`) are on `main` (pull request #17, merged). Duitku still needs
one real sandbox payment with the user's own merchant code and API key (Pengaturan aplikasi); the callback only reaches a
deployed Worker, locally the buyer's return or Cek Status settles the order. Local order TB-261213000009 is an unpaid online
one (made with a fake key, since removed). After a review (2026-12-14), the alarm never gives up on a transaction
Duitku does not answer (it asks again up to hourly and notes `online_unchecked` on the order after 6 tries), and a
payment that revives an expired order notes `online_oversold` when its stock went below zero. Known, left as is: two
simultaneous Bayar Sekarang clicks can open two Duitku pages; paying online after reporting a transfer marks the
pending report accepted.

Next: review and commit the uncommitted 2026-12-20 admin UX port (optional browser spot-check for `/admin/order/list`,
`/admin/store/shipping`, `/admin/product/category/list`, and `/admin/staff/:id`), and decide separately on the deferred
`websiap-nicostore` items: global `shopkit.variations` toggle (recommend default `true`), single-page adaptive product
form, generic Indonesian `docs` plugin, and Indonesian `scripts/seed.ts`.

Pre Order follow-ups the user may pick: the estimate on printed invoices and packing slips (not shown yet), then
DP (down payment, Berdu's model) or a list/campaign PO (a publisher's partner model), both on step 13's data; research in
`research/berdu-notes.md` ("Pre Order") and PLAN.md step 13. Otherwise let the user pick from "Later" in PLAN.md.
A new `/api/admin/shopkit` route needs a rule in `permissions.ts`. Local staff account `kasir` is a limited one for checks.
Phase 11 (Import from Berdu) is put
off by the user. Local data now holds three pages (Tentang Kami, Cara Order, Khusus Agen), the bundle Paket Outfit Santai, the digital product Ebook Resep Nusantara (paid order TB-261213000008) and customer
Dewi Lestari (dewi.reseller@example.com / Dewi-Reseller-2026), approved into group Agen; reseller signup is open; one Checkout Tertinggal record (Rina Wati, the ebook).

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
- ego-browser cannot resize the viewport; the storefront's mobile layout (sticky buy bar, cart summary bar, search row) is unchecked in a browser.
- zsh: in `git show "${B}:path"` keep the braces; `$B:s...` is read as a zsh modifier.
