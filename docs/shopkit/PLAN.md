# Shopkit plan

Spec: [SPEC.md](SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read [HANDOFF.md](HANDOFF.md), then SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step (commits are prefixed `shopkit:`).
3. Run `bun install && bun run check && bun run test` on a clean tree before continuing; fix a red baseline first.
4. Add short notes under **Log** when a decision changes or something surprising happens.

Rules for every step:
- `check` and `test` green at the end of the step.
- New behaviour goes test-first: write the failing test, watch it fail, then implement.
- No remote deploy, secret change, or push without asking the user.
- Migrations are append-only (`shopkit_000N_*`); never edit a committed one.
- UI text and API errors in Indonesian; code, comments, docs, commits in English.
- Admin labels, statuses, and URLs follow SPEC.md (Berdu's); when unsure, check `research/berdu-notes.md`.
- Before building a piece, look for it on `main` and other `usecase/*` branches (AGENTS.md, "Reuse before building").

## Decisions

- **One plugin** `shopkit` (prefix for tables, migrations, RPC methods). `home` and `notes` disabled.
- **Staff** = starter admins, full access. **Customers** = Shopkit's own table and session cookie, reusing the
  starter's password and attempt helpers. Customer pages live under `/akun/*` because `/login` belongs to staff.
- **Price/stock/weight model** = Berdu's ordered rules with "Apa Saja", resolved by a pure, unit-tested function.
- **Storefront** = Hono JSX pages plus one React entry for interactive parts (pattern of `usecase/event`'s site).
- **Images** in R2 binding `FILES`, copying `usecase/event`'s `media.ts` and browser resize.
- **Shipping rates** = manual courier rates per region in the core (user, 2026-12-12). A provider API (Biteship or
  another) is "Later", behind an interface so checkout does not change.
- **Payments** = bank transfer with kode unik and buyer confirmation only (plus Bayar di Tempat). Gateway is "Later".
- **Products** = physical only in the core; digital delivery is "Later".
- **Region data** = cahyadsn's (MIT), served by the separate `usecase/wilayah` app; Shopkit syncs a local
  kecamatan-level copy and never calls the API at checkout (user, 2026-12-12).
- **Contracts** = hand-written `parseX(value: unknown)` like `src/features/notes/contract.ts`.

## Steps

### 0. Preparation
- [x] Berdu explored; notes in `research/berdu-notes.md`.
- [x] Worktree `../websiap-starterkit-shopkit` on `usecase/shopkit`; `bun run init-project shopkit` (class `ShopkitDb`).
- [x] SPEC.md, PLAN.md, HANDOFF.md, AGENTS.project.md written.
- [x] User answered the open questions (2026-12-12): manual rates, bank transfer only, no digital yet, full access for
      staff.
- [x] Baseline `bun run check && bun run test` green; first commit.

### 1. Foundations
- [x] `src/project/config.ts`: disable `home` and `notes`; nav order and labels per SPEC (Berdu's menu).
- [x] Plugin skeleton `src/features/shopkit/` (`plugin.ts`, `contract.ts`, `server.ts`, `client.ts`), `/` placeholder
      storefront, `/app` → `/admin`, `/admin` Home placeholder; verify that `/admin/settings/general` coexists with
      the starter's `/admin/settings`.
- [x] Settings General (`settings.ts`): store name, time zone, address (region later), product defaults, Kurangi stok
      ketika, expiry and warning, invoice prefix/format/start, unpaid reminder. Page `/admin/settings/general`.
- [x] Order number generator (pure, all 8 formats, time-zone aware) with tests; counters table in `shopkit_0001`.
- [x] R2 binding `FILES` in `wrangler.jsonc` and `src/project/env.d.ts`; media upload route copied from
      `usecase/event` with its tests.

### 2. Products
- [x] `pricing.ts`: rule resolution for price (with reseller group and min qty), stock, weight; combination listing
      and uncovered-combination warnings. Unit tests first (SPEC acceptance 1).
- [x] Migration `shopkit_0002_products`: products, images, groups, options, rules, stock history, categories.
- [x] Remove images nothing uses (`removeUnused` from `usecase/event`), now that products reference them.
- [x] Admin: product list, form (General, Variasi, Harga, Stok, Berat), duplicate, delete.
- [x] Archive instead of delete once orders exist (Phase 4). (Markdown descriptions: done with the product page.)
- [x] Kategori; Kelola Stok (Tambah/Setel) and Riwayat Stok.
- [x] Katalog (manual and by condition).

### 3. Regions and shipping
- [x] Local `shopkit_regions`/`shopkit_postal_codes` (kecamatan level) filled by a sync from the wilayah app
      (Pengaturan > Pengiriman, version then ETag check); region search on the local copy, with tests.
- [x] Store address in General uses the region search.
- [x] Custom courier (rates per region, Dihitung di Checkout / oleh Staf), Ambil di Toko; weight rounding.

### 4. Storefront and checkout
- [x] Layout, home sections, product list/category/catalog, product page (variation picker, prices from rules).
- [x] Cart (browser) and server re-pricing endpoint.
- [x] Bank transfer settings (accounts, instruksi, kode unik); Bayar di Tempat.
- [x] Checkout (3 steps, region search, rates, dropshipper); order creation in one write (stock, kode unik, number)
      with the race test (acceptance 7).
- [x] Invoice page (read-only part done with checkout), Konfirmasi Pembayaran (with proof upload), Batalkan Pesanan;
      `/konfirmasi` page.
- [x] `/checkout/new?p[0][id]=…` compatibility: moved to Phase 9 (it only helps a store moving from Berdu). `/product/:slug` redirect is done.

### 5. Order management
- [x] Order list with tabs, search, filters; detail with timeline and Laba.
- [x] Payment actions (Tandai Terbayar, Konfirmasi Pembayaran, Tolak, Expired, Ubah Metode, Ubah Total).
- [x] Shipping actions (Telah Dipacking, Kirim Barang all/partial with resi, Ubah Resi, Batalkan, Tandai Sampai).
- [x] Stock moments per "Kurangi stok ketika", Kurangi/Kembalikan Stok; expiry in `alarm` (expiry warning and unpaid reminder emails move to Phase 8).
- [x] Print pages: Invoice, Packing Slip, Thermal (bulk).
- [x] Edit Order. Duplikat moved to Phase 9 (it makes a draft).

### 6. Customers and resellers
- [x] Customers admin (list tabs, detail, form, addresses), guest customers created by checkout.
- [x] Customer signup/login/logout/forgot password (`/akun/*`), account page, order history, saved addresses.
- [x] Login Sebagai Pelanggan, Ubah Password.
- [x] Reseller groups and the product Reseller tab; reseller prices on storefront and checkout.

### 7. Discounts
- [x] Pure evaluation (`discounts.ts`) of all 7 types and conditions, with tests.
- [x] Admin list and form; checkout coupon field with matching coupons; limits enforced in the order write.

### 8. Notifications
- [x] Template rendering (Berdu variable names, optional spaces) with tests.
- [x] Email templates via `mail` outbox for each order event and customer event; "Kirim Email" ticks; test send.
- [x] Scheduled emails (Order Akan Expired, Peringatan Belum Dibayar) and mail retries in the alarm.
- [x] Riwayat Email page (from `mailStatus`/outbox metadata).
- [x] WhatsApp templates and `wa.me` buttons on order detail.

### 9. Refunds, returns, drafts
- [x] Buyer refund request; Refund Order (3 value modes), Tolak Refund, Batalkan Refund.
- [x] Retur page (all/partial), Retur Diterima with Kembalikan Stok.
- [x] Draft orders (form, list, Tetapkan Order) with the computed rates.
- [x] Duplikat order (as a draft; moved from Phase 5).
- [x] `/checkout/new?p[0][id]=…` (Berdu checkout links become a filled cart; moved from Phase 4, goes with the Berdu import).

### 10. Reports
- [x] Laporan Penjualan (data modes, filters, breakdowns), per-product detail report, Home dashboard figures.
- [x] CSV/XLSX export of orders, products (import shapes), customers.

### 11. Import from Berdu
- [ ] Browser-side `.xlsx`/`.csv` reading (check other branches for a parser first), preview with row errors.
- [ ] Produk Baru (images fetched into R2), Update Harga/Stok/Berat, Pelanggan; keep `P-` codes.
- [ ] Acceptance 6 with Berdu's sample files as fixtures.

### 12. Extras chosen by the user (2026-12-13)
- [x] Order Custom Labels: label sets of coloured statuses with a default; picked on the order, shown and filtered in
      the order list, Laporan Penjualan, and the order export.
- [x] Spesifikasi Produk: named spec tables attached to products, shown on the product page.
- [x] Turnstile on checkout (copy usecase/donations' widget and server check).
- [x] Digital products. Agreed with the user (2026-12-13): files (private in R2) and/or links, plus a note for the
      buyer; delivered automatically when the order is Terbayar (email + downloads on the invoice page; staff can
      resend); carts may mix physical and digital (shipping only for physical items; an all-digital order needs no
      address or courier, its shipping is Tidak Perlu, and Bayar di Tempat is not offered); downloads unlimited while
      the order is Terbayar. Steps:
  - [x] 4a. Tipe Produk Fisik/Digital, digital files and links, buyer note (product form, private upload).
  - [x] 4b. Cart and checkout: no shipping for an all-digital order, shipping weight from physical items only.
  - [x] 4c. Delivery on Terbayar: email, invoice downloads, download route, staff resend.
- [x] Reseller signup. Agreed with the user (2026-12-13): a dedicated page `/daftar-reseller` (not a general form
      builder) with fixed fields (phone, kecamatan) and questions staff can edit; the buyer must sign in to a customer
      account first; staff approve (choosing the group) or reject with a reason, and the buyer is told by email.
- [x] Checkout Tertinggal. Agreed with the user (2026-12-13): recorded when a buyer fills email/phone at checkout and
      does not order; staff see Order > Tertinggal (WhatsApp button, recovery link); one automatic reminder email
      after N hours (setting) with a link that restores the cart; removed once the buyer orders.
- [x] Bundle (step 7). Agreed with the user (2026-12-13), like Berdu: a bundle has groups; in each group the buyer picks one
      product (and variation) from the group's list; a group may be optional (offered ticked or unticked); price type
      Total Jumlah (sum of the picks), Flat, Potongan (Rp off) or % off. Stock and weight follow the picks. Its own page.
- [x] Staff permissions (step 8). Agreed with the user (2026-12-13): per action, like Berdu (not per menu). The starter's system
      pages (Staf, Pengaturan aplikasi, Logo & aplikasi, Backup) are closed to limited staff through a new admin-access
      filter on `main` (default: today's behaviour), made first in a pull request (ask before pushing).
- [x] Halaman Tambahan (step 9): the store's own Markdown pages, linked in the footer.
- [x] Pembayaran Online with Duitku (step 10): hosted payment page, callback, status checks. A real sandbox payment is
      still to be tried with the user's own keys.

### 13. Pre Order, full payment (agreed with the user 2026-12-14)
Research: `research/berdu-notes.md` ("Pre Order", DP model) and the comparison with a publisher's partner guide
(plain PO paid in full up front; a partner-only "list" PO paid at the end). This step builds only the shared base,
paid in full; DP and list/campaign PO come later on the same data.

- **Toggle.** Setting `shopkit.preorder` (boolean, default off), shown as a Fitur box on Pengaturan > General. Off:
  the product form hides the Pre Order fields, the storefront treats every product as ready stock, and nothing PO
  shows at checkout. Products keep their PO data, so turning it on again restores it. Orders already made stay marked
  Pre Order (history does not change).
- **Product** (side panel, only when the feature is on): checkbox Pre Order and an estimate, chosen per product:
  Waktu proses (1–365 days, counted from payment) or Perkiraan siap (a date). Per product, not per variation; a
  digital product cannot be pre-order. Columns `preorder_days` / `preorder_date` (both null: ready stock). Stock works as today: tracked stock is the PO
  quota (sold out = "Kuota pre-order habis"), untracked stock means no limit.
- **Storefront.** A "PRE ORDER" badge on product cards and the product page, with "Siap dalam N hari" or "Perkiraan
  siap <date>". Cart, checkout, invoice page and order emails mark the PO lines with the same note.
- **Checkout.** Paid in full by every method except Bayar di Tempat (not offered when the cart has a PO line, like
  the all-digital rule). Expiry, unique code, Duitku and confirmation work as for any order.
- **Order.** Order items snapshot `preorder` and the estimate at checkout (a later product edit does not change
  them; columns on `shopkit_order_items`). The order detail shows a Pre Order badge and the expected ready date
  (paid date + N days, or the fixed date). Order list: a Pre Order filter and badge. Shipping uses the usual Kirim Barang when the goods are in; no
  new status. The order export gains a Pre Order column.
- **Mixed carts**: PO and ready lines may share an order; it ships whole when the PO is ready, and checkout says so.
- Steps:
  - [x] 13a. Setting and Fitur box; product columns and form fields; validation (`preorder.test.ts`).
  - [x] 13b. Storefront badge and estimate; cart/checkout notes; COD rule; order item snapshot (checkout, staff drafts,
        and order edits, where items already in the order keep their estimate). `preorder.ts` holds the toggle helpers
        (`forSale` strips estimates while the feature is off).
  - [x] 13c. Admin order badge, ready date, list filter, export column; invoice page and email note. The ready date
        is the latest item date or payment + the longest days (`readyOf`); emails mark items in `products`/`product_N`.
        Print views (invoice, slip) do not show it yet.
  - [x] 13d. Tests for each, including the feature off (`preorder.test.ts`, 11 tests).
  - [x] 13e. Browser check of the whole flow (settings, product form, store, checkout, order detail, list, invoice),
        2026-12-14 on the local dev server: all as designed.

### 14. PO List (approved by the user 2026-12-22)
Spec: SPEC.md, "PO List (optional)". Each table joins with the step that fills it.

- [x] 14a. Setting and Fitur box (refuses to turn off while a list runs), periods and products (migration 0033), `po.view`
      and `po.manage`, period list and form, publish, cancel, delete a draft (`po.test.ts`; acceptance 1, 11 for these).
- [x] 14b. Partner screens `/akun/po` and `/akun/po/:code`; entries, events, members; quota and maximum; staff reductions;
      unmet demand; group and estimated price at closing; quotas not below what is filled in; the store's PO box and
      `/po/:code` (`po-list.test.ts`; acceptance 2 to 6, 14, and 11 for `po.lists`).
- [x] 14c. Staff open payment and confirm the deadline; checkout from the list, several orders, what is left (`po-pay.test.ts`; 7, 8).
- [x] 14d. Recap, export, extensions, "Bisa ditindak" and actions, cancelling one product, Selesai (`po-follow.test.ts`; 10).
- [x] 14e. Four email templates and the scheduled reminders; the whole flow on phone and desktop (`po-mail.test.ts`; 9).
- [x] 14f. Results at Selesai, the two report screens, export and print, permission Lihat laporan PO (`po-report.test.ts`; 11, 12, 13).

### 15. Paket A: promosi dan kepercayaan (approved by the user 2026-12-27)
Spec: SPEC.md, "Paket A", with the user's answers under "Decisions".
Everything is in the plugin `shopkit`; no starter change is needed. Each step is one session, ends with green `check` and `test`,
and brings its own route rules in `permissions.ts`. The next migration is `shopkit_0040`.

The small, finished-by-themselves steps come first; tracking comes before the feed because both use the same item ids.

- [x] 15a. **Lacak.** `tracking-link.ts` (pure: known couriers, own address, encoding), `couriers.tracking_url` with the field Alamat
      lacak, links on the invoice page and in the order detail (shipments, returns), `{{ tracking_link }}`, the default email. Check each
      courier's address against its own site first; one that is not proved gets only its tracking page.
      Exit: an order with two shipments shows two right links to buyer and staff. Tests: TC-14, TC-15.
- [x] 15b. **Checkout Links.** `buildCheckoutLink` next to `parseCheckoutLink`; menu Apps with tabs (`SectionNav`, `client.ts`, `PAGES`,
      `MENUS`); the page, reusing `AddProduct` from `OrderEdit.tsx`; `/checkout/new` keeps campaign parameters.
      Exit: a link made in admin opens Checkout with its items and coupon. Tests: TC-12, TC-13 (browser), TC-28 for this page.
- [x] 15c. **Sitemap and robots.** Copy the shape of `usecase/urunjawab` and `xml()` of `usecase/blog`; the separate cache that orders do not
      clear, with the list of writes that do not; the Worker's one-hour copy.
      Exit: `/sitemap.xml` lists the public store and nothing else, and an order does not rebuild it. Tests: TC-16, TC-27 (sitemap).
- [x] 15d. **Reviews, server side.** Migration (`shopkit_reviews`, numbers on products), `review.ts` (pure: rules, when the form opens) and
      `reviews.ts` (Durable Object: save, delete, hide, show, reply, `tally`), from `usecase/kioslink`, with the order's secret instead
      of an email session; setting `shopkit.reviews`; public API under `api/shopkit/invoice/[number]/`; the admin API with
      its permissions `review.view` and `review.moderate` (every admin route needs a rule). No screen yet.
      Exit: the rules hold through `call()` and RPC. Tests: TC-02 to TC-06, TC-08, TC-11.
- [x] 15e. **Reviews in the store.** Form on the invoice page, stars on cards, section on the product page, `/produk/:slug/ulasan`, JSON-LD;
      stars changed on cached cards instead of clearing the cache; the Fitur box.
      Exit: a guest reviews a delivered order and sees it on the product page; off, no trace is left. Tests: TC-01, TC-07, TC-09, TC-10.
- [x] 15f. **Reviews in admin.** Tab Ulasan, hide with a reason, reply, shown only with their permission; `{{ review_link }}` and
      the WhatsApp template Minta Ulasan.
      Exit: limited staff do exactly what their permission says; on phone and desktop. Tests: TC-28 for reviews; TC-01 for the tab.
- [x] 15g. **Tracking, base.** Settings and `/admin/app/tracking`, permission `settings.marketing`, `tracking.ts` (pure: ids, consent, item ids),
      `site/tracking.ts` with the bar and page views from `usecase/kioslink`, TikTok from `d3d878b177`; `storePage` gets an explicit "tags
      may run" option, off by default, and pages without it send `Referrer-Policy`.
      Exit: with made-up ids nothing is requested before Izinkan, and no private page can hold a tag. Tests: TC-17, TC-18, TC-19, TC-28
      for this page.
- [x] 15h. **Tracking, shop events.** ViewContent to AddPaymentInfo in the islands; `orders.tracked_at`, claiming a purchase in one write (in
      `NON_STOREFRONT_WRITES`), marking drafts and old orders; `/terima-kasih`.
      Exit: a purchase on phone and laptop counts once. Tests: TC-20, TC-21 (browser).
- [x] 15i. **Feed.** `feed.ts` (pure: product to items, reasons for leaving out), `/feed/:token.xml`, `/admin/app/googleShopping` with the
      verification code; `/produk/:slug?v=` renders the combination's price on the server. Measure CPU and size with 500 products and
      with 2,000 items, then set the limit.
      Before building: `/robots.txt` closes `/feed/` (15c). Check in the documentation of Google, Meta, and TikTok whether their feed
      fetchers obey robots.txt, and open it if they do (`CLOSED` in `routes/public/robots.txt.tsx`, SPEC "Sitemap and robots").
      Exit: every item's price equals its page's. Tests: TC-22 to TC-26, TC-27 (feed), TC-28 for this page.
- [ ] 15j. **Proof outside the tests.** The whole flow on phone and desktop; real ids at Meta, TikTok, and Google (their test views show the
      events); Merchant Center reads the feed from a deployed store. Needs the user's accounts and an explicit go for the deploy.
      Exit: what could not be checked is listed in HANDOFF.md. Tests: TC-29; TC-13 and TC-21 again on the built app.

### 16. Paket B: poin, saldo, dan afiliasi (SPEC approved by the user 2026-12-31; in progress)
Spec: SPEC.md, "Paket B". **Stage 1 (`0.3.0`) and Stage 2 (`0.4.0`, `771b6b0c31`, migrations up to `shopkit_0054`) are released; next: try `0.4.0` on one real shop, then Stage 3 (`16k`–`16n`, not approved to start yet).** Build notes for 16a to 16j (tables, rules, call sites, test recipes, Stage 1 & Stage 2 proofs): [phases/F16-paket-b.md](phases/F16-paket-b.md).
Everything is in the plugin `shopkit`; no starter change is needed. Each step is one session, ends with green `check` and `test`, and brings its
own route rules in `permissions.ts` and its own tables. The next migration is `shopkit_0055`; appended one by one, so a stage can be released alone.
Three stages in this order: 2 needs the base of 1, 3 needs the base of 1, and commission into the balance needs 2.

**Stage 1: points and rewards**

- [x] 16a. **The base (risky).** `turnover.ts` (pure: net, arrival, ready day) and `settle.ts` with `settleOrder`, called wherever `payment_status`, `shipping_status`, `total`, or a refund changes: `orders.ts`, `order-admin.ts`,
      `online.ts`, `expiry.ts`, `drafts.ts` (`refreshPoResults` already stands at some of them). `recount`. Migration: turnover. Nothing shows yet.
      Exit: orders in every state have the right turnover row, and the store's own tests pass unchanged (only `upgrade.test.ts` learns the new migration). Tests: TC-31 (turnover), TC-32, TC-33.
- [x] 16b. **Points.** `ledger.ts` (the one writer; the rules of `origin/usecase/bimbel` `src/features/bimbel/balance.ts`), periods, accumulation, takeback, the alarm's daily part and closing, starting date, settings, Ubah Poin. Migration: periods, entries.
      Exit: a year can be played through in a test, from the first order to closing. Tests: TC-34 to TC-38, TC-42; TC-31 for points.
- [x] 16c. **Rewards, server side.** Catalog, windows, redemptions, emails, limits. Migration: rewards, windows, redemptions.
      Exit: a partner redeems twice in the allowed ways and not a third time. Tests: TC-39, TC-40, TC-41.
- [x] 16d (part 1). **Admin server side.** Permissions (`point.view`, `point.redeem`, `point.edit`, `point.manage`), `points-contract.ts`, all `/api/admin/shopkit/` routes for points/rewards/windows/redemptions/customer points/delete-info/refund-preview, `HomeView.redemptionsWaiting`, strict privacy (`bankOwner` & `address` hidden outside `point.redeem`; list always masked), Ubah Poin rate limit (10/15m), paced `count` job (`shopkit_0046_count_pacing`: 200/step, 1 min apart, 8,000/day, `count-preview` with partial index `shopkit_orders_paid_at`), keyset-paged exports (`points`, `redemptions`).
      Tests: TC-30, TC-62, TC-63 for points (`points-admin.test.ts`).
- [x] 16d (part 2). **Screens in admin.** Apps > Poin Loyalitas (Aturan, Hadiah, Jadwal), Penukaran Hadiah, the customer's card, the refund dialog's warning, export menu entries, menus & sidebar, delete-customer warning dialog. Reuse `SectionNav`, `ImagesField`, `ExportMenu`.
      Exit: staff set up both ways, and limited staff see only their part. Tests: browser checks (desktop & 360 px) + TC-62 UI checks.
- [x] 16e (part 1). **`/akun/poin` and customer API.** Page (`/akun/poin`), `/akun` summary link, `GET`/`POST /api/shopkit/points`, `DELETE /api/shopkit/points/[code]`, `shopkit_0047_store_points_indexes`, shared `rewardAvailability` & `parseRedeemPayload` (`points-contract.ts`), `staff_redemption_new` `?code=` deep-link in `RedemptionList.tsx`, TC-52 privacy & staff-as-customer masking/refusal, idempotency + 409 state-preserving refresh, closed-period cancel void warning, 40-state parity test, row budget `< 200` (`storeRewards` = 170 read / 0 written).
      Tests: TC-52, `store-points.test.ts` (6 tests), browser check (1280 & 360 px, light & dark).
- [x] 16e (part 2). **Proof of Stage 1:** upgrade from 0.2.0 (`DIFFS []`), restored backup (`0.2.0` + full `0.3.0` with continuation), measured rows (TC-65), TC-62 matrix in `F16-paket-b.md`, release notes (`## 0.3.0`, 1,796 chars) & `installer.json` prepared, whole-flow browser proof (TC-66, port 5198).
      Fixes found & made test/screenshot-first: `email-templates.ts` (`points_expiring` inclusive `"paling lambat"` wording), `admin/RedemptionList.tsx` (calm neutral `Dibatalkan` badge).
      Exit: stage 1 can be released (`0.3.0`, pending user approval to tag/push). Tests: TC-64, TC-65, TC-66 for points (`stage1-proof.test.ts`).

**Stage 2: balance**

- [x] 16f. **Balance, base + expiry.** Entries with the database's own check (`CHECK after >= 0`, `ledger.ts` sole writer), Ubah Saldo, Apps > Saldo Pelanggan with `Masa berlaku saldo` (1–60 months, default 12; PADG 32/2025 art. 47 (2) d), expiring-30 summary, total held (even while off), and read-only Cocokkan, `/akun/saldo`, `Saldo Bertambah` (default off) + `Saldo Akan Hangus` (default on) emails, permissions (`balance.view`/`balance.edit`/`balance.manage`).
      Checkout does not know it yet.
      Exit: staff change a balance, two at once cannot overspend it, balances expire cleanly with rolling `valid_until`, paused while off (+30 days on re-enable). Tests: TC-43 (ledger), TC-52, TC-62, TC-63, TC-79..TC-81 (`balance.test.ts`, `balance-expiry.test.ts`).
- [x] 16g. **Paying with it (riskiest).** `orders.balance_used`, `balance_state`, `balance_full`, `checkout_key` (`shopkit_0052_order_balance`, `ADD COLUMN` only: 370 read / 2–4 written at 50k orders vs 100,378 written recreating `payment_method`), `dueOf`/`ORDER_DUE_SQL` and `effectivePaymentMethod`/`ORDER_METHOD_SQL` in `payment.ts`, idempotent `holdOrderBalance`/`returnOrderBalance`/`reclaimOrderBalance` in `balance.ts`, checkout UI (`CheckoutPage.tsx`) + `seenBalance` + `checkoutKey` + `allowPartial` setting, invoice `Sisa bayar`, Duitku amount/check/late-payment reclaim, staff late `Tandai Terbayar`, 16i guards (`refund`/`refund_item`/`total`/`method`/`editOrder` refused 409 while held).
      Before writing: every reader of `total` and `payment_method` audited in `phases/F16-paket-b.md`.
      Exit: an order paid in part or whole goes through every end without losing or doubling a rupiah. Tests: TC-43 to TC-47, TC-31 (`order-balance.test.ts`).
- [x] 16h. **Sisa bayar on every screen**: checkout, invoice, confirmation, order detail and list, print (incl. COD packing slip), emails (default & shop-edited via `{{ balance_used }}`/`{{ amount_due }}`), WhatsApp, reports (`balanceUsed` + `Saldo` method), Home, export (`Saldo Dipakai`/`Sisa Bayar` at end when balance on or used), plus browser-found fixes (`balance_returned`/`balance_reclaimed` labels, closed returned-balance invoice, `/akun/saldo` link without duplicate reason, `"Izinkan"`, footer year in shop time zone).
      Exit: no place asks for more than Sisa bayar. Tests: TC-44 (texts + Duitku request), TC-50 (`order-balance-screens.test.ts`, `templates.test.ts`).
- [x] 16i. **Changes and refunds of mixed orders (risky)**: `shopkit_0053_mixed_refunds` (`ADD COLUMN` only: `refund_balance`, `refund_money` on `shopkit_orders` and `shopkit_order_items`), `splitRefund` (balance first, rest money; deleted customer = all money with `"Akun pelanggan sudah dihapus."`), `returnBalanceRefund`/`reclaimBalanceRefund` (runs while off; atomic `Batalkan Refund` refusing spent/expired/deleted), `Ubah Metode`/`Ubah Total`/`Edit Order`/`shipping_cost` keeping held balance with kode unik & `ONLINE_MIN` on Sisa bayar and expiring pending Duitku links, `balanceDeleteBlockReason` allowing deletion of paid/finished orders, returned COD `isBalanceClosed`/`isAwaitingPayment`/`isCodReturned`, `Refund Saldo`/`Refund Uang` export columns, temporary 16g 409 guards removed, UI dialogs showing exact transfer amount before click.
      Exit: the parts always add up to what was paid. Tests: TC-48, TC-49, 3,000-step random simulation, omzet/points parity vs all-cash (`mixed-orders.test.ts`).
- [x] 16j. **Points into balance**, by hand and "Langsung jadi saldo"; proof of the stage as in 16e.
      Exit: a store set up in Berdu's way works, and stage 2 can be released. Tests: TC-51; TC-64 to TC-66 for the balance (`points-convert.test.ts`, `stage2-proof.test.ts`).

**Stage 3: affiliates**

- [x] 16k. **Program and members.** App settings, program, codes, `/daftar-afiliasi` (from the reseller signup), terms with versions, stop, permissions (`shopkit_0055_affiliates`, `affiliate-contract.ts`, `affiliates.ts`, `Apps > Afiliasi`, `Pelanggan > Afiliasi` tabs `Anggota` + `Program`, `/akun/afiliasi` compact form, 3 affiliate email templates hidden while off).
      Exit: a customer joins by both ways and has a code. Tests: TC-61; TC-30, TC-52, TC-62, TC-63 for affiliates (`affiliates.test.ts`).
- [x] 16l. **Whose order (risky).** The code in the browser and its removal from the address before the tags run, consent, last click, coupon + code,
      own purchase (told only to the affiliate's own session), resellers; the row written with the order (`shopkit_0056_order_affiliates`, `affiliateHeadScript`, `applyDiscounts` exact-first + last-separator split, `COUPON_INPUT_MAX=51`, `orderFor` strips `affiliate` without `affiliate.view`, `/product/[slug]` preserves query, `shopkitSaveAffiliateSettings` clears storefront cache).
      Exit: the right affiliate, or none, stands on each order, and public pages stay as they were. Tests: TC-53 to TC-57, TC-68 (`order-affiliates.test.ts`, Chromium TC-57 HAR).
- [x] 16m. **Commission and payout.** Part 1 done (`ac7b92de97`, O1–O5 fixed in `2df60c2906`). Part 2 done locally (payouts up to last day of last month, `shopkit_0058_affiliate_payouts`, optional `Potongan pajak (Rp)` on `Tandai Dibayar` bank transfer per Decision 24, `Masukkan ke Saldo`, `Batalkan Pencairan`, Home reminder, tab `Pencairan`, bank snapshot erased on customer deletion, extended `TC-31` across 2 months & year turn, 500/5,000 read measurement).
      Exit: a month is earned, refunded in part, and paid once. Tests: TC-59, TC-60, TC-67; TC-31 for commission (`commissions.test.ts`).
- [x] 16n. **Screens**: Part 1 done (`d7c2a9fc28`, Q1–Q6 fixes `e2406ce42e`: `/akun/afiliasi` with link maker own-shop only, coupons, product picker, balance, `Komisi`/`Penyesuaian`/`Pencairan` tabs with `LIMIT 21` `hasMore` paging, tax split only when `> 0`, masked bank, plain-word rules, zero buyer/order/product PII in JSON & HTML, `Jadikan Afiliasi` card on admin customer detail). Part 2 done locally (exports `Transaksi Afiliasi` & `Pencairan Afiliasi` incl. `Potongan pajak` and `Ditransfer`, `Komisi Dicairkan` email with no email on cancel, `stage3-proof.test.ts`, Stage 3 cost table in `SPEC.md`, draft `## 0.5.0` release notes with no version bump).
      Exit: stage 3 can be released. Tests: TC-58; TC-62 to TC-66 for affiliates (`affiliate-portal.test.ts`, `stage3-proof.test.ts`).

**Riskiest, and what proves them**

1. **16g, a balance in checkout and payments.** It touches every place that asks for money. Proof: TC-44 compares the amount everywhere for one order, TC-45 to
   TC-47 cover each end, and the list of readers of `total` is in the log.
2. **16a, one door.** One forgotten place leaves points or money wrong without a message. Proof: TC-31 plays random actions and compares with a fresh count after each;
   it is written first and must fail while a call is missing (take one out to see it).
3. **A late payment of an order whose balance went back** (16g). Proof: TC-47, through Duitku's answer and by staff.
4. **Refunds of mixed payments** (16i): a way to cash out or to be paid twice. Proof: TC-49 with many partial refunds, random amounts.
5. **The turn of the year** (16b): two periods open, late orders, a late alarm. Proof: TC-35, TC-36 with a set clock.
6. **Who the affiliate is** (16l), next to consent and cached pages. Proof: TC-53 by comparing HTML and headers, TC-57 in a browser with all other hosts closed.
   Buying for oneself under another name cannot be proved away; staff can refuse a commission.

### Later (pick after the core, with the user)
**Next package after Paket B, wanted by the user:** partner tiers, discount levels that rise and fall with net turnover (rules to express:
`research/partner-program-notes.md`; the turnover is recorded from 16a on).

Not started: courier rate provider API (Biteship or another), provider online booking and tracking, QRIS
auto-matching, Pre Order with DP, Multi Gudang, Smart Notif, Segmen,
Newsletter, Blog, page-view counter, Berdu API import, Formulir Data (a general form builder; reseller signup got its
own page instead); and, left out of Paket A: review photos, an automatic email asking for a review, several pixels per
service, Conversions API, brand and GTIN fields.

Done in Phase 12, so no longer here: digital products, Bundle, staff permissions, reseller signup, Checkout
Tertinggal, Order Custom Labels, Spesifikasi Produk, extra pages (Halaman Tambahan), Turnstile on checkout, and the
payment gateway (Duitku).

## Log

- 2026-12-12: Berdu trial explored (admin, buyer flow, apps, import samples, API docs). Project named `shopkit`.
- 2026-12-12: Phase 1 done. Store settings are hidden `shopkit.*` settings edited on `/admin/settings/general` (pattern of
  the `brand` plugin); Nama Toko is `site.title`. Server code for settings and counters is in `general.ts` (no single
  `server.ts`). `/app` sends admins to `/admin` (members see a no-access note; a project filter lands admins on
  `/admin` after login). Sub-pages of a menu are tabs (`admin/SectionNav.tsx`). The upload route exists; deleting
  unused images waits for products (Phase 2).
- 2026-12-12: Phase 2 products done except Katalog. Rules resolve in `pricing.ts` (first matching rule; for wholesale the
  highest reached tier wins); the form's state helpers are pure in `product-form.ts`. Server code is `products.ts`;
  migrations moved to `migrations.ts`. Stock rules keep ids across edits and every change writes `shopkit_stock_history`
  (history survives product deletion). Products are addressed by public code `P-xxxxx`. Reseller price rules wait for
  reseller groups (Phase 6). New Tailwind classes in new files need a dev-server restart to appear.
- 2026-12-12: Katalog done; Phase 2 complete. Conditions are matched in code (`catalog.ts` `catalogMatches`, price =
  lowest price), not SQL; `catalogs.ts` `catalogProductIds` is what discounts and the storefront will call. A manual
  catalog keeps its order; a condition catalog lists newest first. The catalog preview uses plain `fetch`: a `request`
  POST invalidates every query and would refetch the preview forever.
- 2026-12-12: Region data decided: cahyadsn's `wilayah` + `wilayah_kodepos` (MIT), served as a public API by a new
  project `usecase/wilayah` (started by the user in another session). Shopkit pauses before Phase 3 and will sync a
  local kecamatan-level copy from that API.
- 2026-12-12: Phase 3 steps 1–2 done. The wilayah app's export (wilayah/v0.1.0, `https://wilayah.websiap.my.id`)
  is synced by `regions.ts` `syncRegions`, a `steps` method (network outside the lock): `version.json` first, the
  export only when the version differs (with the stored ETag), parsed and checked whole by `region-data.ts`, then
  replaced in one transaction; failures keep the old data and record `last_error`. Source URL is the hidden setting
  `shopkit.regionSource`. The store address keeps `shopkit.storeDistrict` (kecamatan code, checked against the local
  data). Search: every word must appear in the full label; names starting with the first word first, then by name.
  Tests stub `globalThis.fetch`, which reaches the Durable Object in the test runtime. Known: on
  `/admin/settings/shipping` the sidebar highlights the starter's "Pengaturan aplikasi" (`/admin/settings` is the
  longest matching href); fixing it needs a nav match option on `main`.
- 2026-12-12: Phase 3 done. Couriers (`couriers.ts`, `shipping.ts`, migration `shopkit_0005_couriers`) have one rate
  per region ('' = all of Indonesia); the most specific region holding the kecamatan wins (codes match by whole
  segments). Per-kg rates charge at least 1 kg after rounding (`shopkit.weightRounding`: ceil, 0.3 kg tolerance, or
  exact); a line weighs the larger of actual and volume weight (P×L×T/6000). "Dihitung oleh Staf" couriers quote
  `cost: null`. Ambil di Toko is a setting (`shopkit.pickup`, `shopkit.pickupNote`), listed last at cost 0.
  `quoteShipping(sql, district, grams)` is what checkout and the order write must call. A rate whose region a later
  sync removed stays on its courier, flagged on the admin. COD per courier waits for payments (Phase 4).
- 2026-12-12: Phase 4 step 1. Storefront pages (`site/Document.tsx` `storePage`, `site/lists.tsx`, `site/parts.tsx`,
  routes `/`, `/produk`, `/kategori/:slug`, `/katalog/:slug`, `/produk/:slug`, `/product/:slug` → 301) read through
  `storefront.ts`. Lists show public, priced products (sold-out ones hidden when `shopkit.outOfStock` is `hide`);
  `link` products open only by URL, noindex. The product page sends the island no cost prices or SKUs. The island
  (`site/main.tsx`, on every page for the header cart count) mounts `ProductBuy`, which uses `picker.ts` (pure,
  tested): range until every group is chosen, sold-out options disabled, wholesale tiers, qty within min/max/stock.
  The cart is `localStorage` `shopkit.cart` (`site/cart.ts`: `{code, combo, qty}` only). Descriptions render with
  `markdown.ts` copied from `usecase/lms`. Home sections are fixed (hero, categories, catalogs, newest) until
  Tampilan. "Beli Sekarang" goes to `/keranjang`, which is step 2.
- 2026-12-13: Phase 4 step 2. `/keranjang` (island `site/CartPage.tsx`) prices the browser's cart through public
  `POST /api/shopkit/cart` (read only, no rate limit). `cart-pricing.ts` `priceCart` is pure and is what the order
  write must reuse: lines in order, combinations sharing a stock rule share its stock, qty capped by stock left and
  `maxQty` and raised to `minQty` (`problem: 'qty'`, the page writes the fixed qty back), hidden/unknown products or
  combinations are `gone`, no stock is `sold_out`; totals (subtotal, grams with volume weight, count) leave those out
  and `ready` is false until they are removed. No cost prices or SKUs in the answer.
- 2026-12-13: Phase 4 step 3. Pengaturan > Pembayaran at `/admin/settings/payment` (a tab beside Pengiriman, so the
  page sits under Pengaturan; Berdu's `/admin/payment/list` redirects there). Accounts in `shopkit_bank_accounts`
  (migration `shopkit_0006_bank_accounts`, ids kept across saves); `shopkit.bankTransfer`, `transferInstructions`,
  `uniqueCode` (add/subtract/off), `uniqueCodeMax` (1–999, default 999), `cod`, `codNote`. Bank transfer on needs an
  account. `payment.ts` has the pure `pickUniqueCode` (random start, walks up past codes unpaid orders hold) and
  `applyUniqueCode` (subtracting never goes below 1 rupiah) for the order write. Home's checklist now checks
  products and payment.
- 2026-12-13: Phase 4 step 4. Migration `shopkit_0007_orders` (orders with buyer/address/shipping snapshots and Berdu
  status codes, `order_items` with name/variant/sku/cost/stock rule snapshots, `order_events`). `orders.ts`
  `createOrder` runs in one `transactionSync`: checks kecamatan, postal code, courier option (`quoteShipping` on
  the cart's grams), payment method; re-prices with `priceCart` (any line problem → 409 "stok habis atau berubah");
  compares `expectedTotal` (subtotal + shipping the buyer saw) → 409 on change; then counts the visitor's attempt
  (`reserveAttemptKeys`, 10 orders per 15 minutes per IP, failures not counted); numbers it, picks a kode unik
  among unpaid/confirmable/awaiting orders, reduces stock when "Kurangi stok ketika" is Checkout (history reason
  `checkout`, ref = number), sets `expires_at` from "Expired Setelah". "Dihitung oleh Staf" → `awaiting_shipping_cost`
  with null cost and total; Bayar di Tempat → `cod`, no kode unik. Public routes: `POST /api/shopkit/checkout/preview`,
  `POST /api/shopkit/checkout`, `GET /api/shopkit/invoice/:number?s=`, `GET /api/shopkit/regions?q=` (local copy, no
  rate limit: it only reads). Pages: `/checkout` (island `site/CheckoutPage.tsx`, buyer data kept in localStorage
  `shopkit.buyer`) and a read-only `/invoice/:number?s=` (amount and account copy buttons via `data-copy`).
- 2026-12-13: Phase 4 step 5. Migration `shopkit_0008_order_payments` (buyer reports with a copy of the account paid
  to, `status` pending/accepted/rejected for staff in Phase 5; `orders.refund_reason`). Invoice actions in
  `orders.ts`: `reportPayment` (unpaid transfer orders → `confirmable`; reduces stock when "Kurangi stok ketika" is
  Konfirmasi Pembayaran oleh Pembeli), `cancelOrder` (unpaid, Menunggu Ongkir, or COD not yet shipped → `cancelled`,
  stock back with reason `restore` when it was taken), `requestRefund` (paid → `refund_requested` with a reason),
  `findOrderLink` for `/konfirmasi` (number + email or phone, 62/0 prefixes match). Stock moves for orders go through
  one `moveOrderStock` (checkout uses it too). Limits per visitor per 15 minutes, counting every attempt that reaches
  the store: 8 reports, 8 lookups, 20 cancels/refunds. The proof image is multipart on the report route and stored
  only when the link can take a report; a failed report deletes it; proofs count as used media. Proof links are
  public but unguessable (`/media/m-<random>`). `image.ts` (`compressImage`, copied from usecase/event) now shrinks
  product images in admin too (they were uploaded raw before). Footer links to `/konfirmasi`.
- 2026-12-13: Berdu checkout links moved from Phase 4 to Phase 9 (user's choice: only useful with the Berdu import).
- 2026-12-13: Phase 5 step 1. Sidebar Order; `/admin/order/list` with Berdu's tabs (`?tab=`; Belum Dikirim means paid
  or COD and not sent, Aktif excludes failed, refunded, and finished), search over number, name, email, phone (also
  bare digits), facets Status Pembayaran and Metode, and a date range in the store's time zone (`dayStart`).
  `/admin/order/detail/:number`: items (Rincian, Laba = (harga − modal) × qty − diskon, items without modal counted
  apart), buyer payment reports with proof, Riwayat with staff names, side column (invoice link copy, buyer with
  WhatsApp link, dropshipper, address or Ambil di Toko, courier, payment, expiry, stock status, buyer note, refund
  reason, Catatan staf saved with an event). Code in `order-admin.ts`; admin labels `ADMIN_PAYMENT_LABELS` (Ingin
  Refund). Report events now read "Rp… dari BANK a.n. NAME".
- 2026-12-13: Phase 5 step 2. `paymentAction` in `order-admin.ts` (one route, `POST /orders/:number/payment` with
  `{ action }`): Tandai Terbayar / Konfirmasi Pembayaran (unpaid, Bisa Dikonfirmasi, COD, expired → paid, `paid_at`,
  pending reports accepted), Belum Dibayar (rejects the report, back to unpaid; gives back stock the report took when
  "Kurangi stok ketika" is buyer confirmation), Tolak Order (reason, before shipping), Tandai Expired, Ubah Metode
  (to COD drops the kode unik; to transfer takes a new one and a new expiry), Ubah Total, Isi Ongkir for Menunggu
  Ongkir (and COD with a staff-priced courier). Stock: becoming paid takes stock not yet taken (covers "Konfirmasi
  Pembayaran oleh Staf" and paying an expired order); refusing or expiring gives taken stock back. Stock history
  reasons `reported` and `paid` added. Detail page: Pembayaran box with the actions; list rows: Isi Ongkir, Tandai
  Terbayar (not for a buyer report: that is checked on the detail), Tandai Expired, Tolak Order. "Kirim Email"
  options come with Phase 8.
- 2026-12-13: Phase 5 step 3. Migration `shopkit_0009_shipments` (shipments with courier, resi, staff; items by order
  position and qty). `shippingAction` in `order-admin.ts` (`POST /orders/:number/shipping`): Telah Dipacking, Kirim
  Barang (all that is left or some items; Terkirim Sebagian until all have gone; resi optional), Ubah Nomor Resi,
  Batalkan Pengiriman (deletes every shipment, back to Belum Dikirim, stock unchanged), Tandai Sampai. Only paid or
  COD orders ship. Stock: taken at the first shipment when not taken yet; with "Kurangi stok ketika" = Pengiriman
  Order, becoming paid no longer takes it (changed from step 2). Stock history reason `shipment`. Kirim Barang page at
  Berdu's `/admin/order/fullfill/:number`; Pengiriman box on the detail; list quick action Kirim Barang; resi in list
  search and on the buyer's invoice page (with Salin resi). `order.sample.ts` exports `productInput`.
- 2026-12-13: Phase 5 step 4. Kurangi Stok / Kembalikan Stok on the detail (`POST /orders/:number/stock`; no taking
  stock for a failed or refunded order; reason `order_reduce`). Order expiry in the plugin's `alarm` (`expiry.ts`):
  unpaid and Menunggu Ongkir orders past `expires_at` become Expired (pending reports rejected, stock back, event
  without staff). Bisa Dikonfirmasi orders never expire by themselves. The alarm points at the next due order;
  checkout, payment actions, buyer reports, and buyer cancels reschedule it (`expiry.rescheduled`). Shopkit owns the
  object's alarm now: periodic region sync, when built, joins this alarm. Expiry warning and unpaid reminder emails
  wait for Phase 8.
- 2026-12-13: Phase 5 step 5. Print pages at `/admin/order/print?type=invoice|slip|thermal&n=…` (a public-folder route
  that checks the staff session, like ulaslink's QR sheet; plain CSS with A4 / A6 / 80 mm page sizes; GET never
  writes). Migration `shopkit_0010_print_marks`; the SPA opens the page with `auto=1` and sets the mark
  (`POST /orders/print-marks`); detail has a Print menu and Status Print toggles; the list has row checkboxes with
  bulk Print and Telah Dipacking. Checked in the browser: the three documents, bulk Packing Slip of two selected orders
  (new tab, both marked). The slip lists every shipment's resi.
- 2026-12-13: Phase 5 step 6, Phase 5 done. Edit Order at `/admin/order/edit/:number` (PUT `/orders/:number`,
  `editOrder` in `order-admin.ts`) while unpaid, Menunggu Ongkir, or COD, and not sent: items keep their snapshot and
  change qty (weight scales) and price; new items are snapshotted from the product with the normal price unless staff
  type one; taken stock moves (give back, then take) and must be there unless the product allows backorder (reason
  `order_edit`); buyer, dropshipper, address (kecamatan) or Ambil di Toko, courier name, cost (empty = Menunggu Ongkir),
  estimate, with Cek ongkir on the page. The kode unik stays (a Menunggu Ongkir order gets one when its cost is set).
  `AdminOrder.address.district` added; `validCombo` exported from cart-pricing.
- 2026-12-13: Phase 6 step 1. Pelanggan: migration `shopkit_0011_customers` (customers with unique non-empty email,
  saved addresses; `shopkit_orders.customer_id` from 0002 is now filled; existing orders get Tamu customers by email,
  codes made from ids). `customers.ts`: list (tabs by `type`, search, Order count, Total Belanja from paid orders),
  detail with orders, save with addresses, delete (orders stay, unlinked); checkout finds the customer by email or
  makes a Tamu one and saves a new address. Admin pages at `/admin/customer` (list; Berdu's `/admin/customers`
  redirects, so the sidebar entry stays lit on `/admin/customer/:code/{detail,edit}` and `/admin/customer/new`).
  Order detail links its customer. `TagsInput` moved to its own file.
- 2026-12-13: Phase 6 step 2. Customer accounts (`customer-auth.ts`, migration `shopkit_0012_customer_sessions`,
  both tables rowless): cookie `<app>_customer` (30 days, SHA-256 stored), starter password hashing and attempt
  limits (5 wrong per email, 20 per visitor, 10 signups per visitor). Pages `/akun/masuk`, `/akun/daftar`,
  `/akun/lupa-password`, `/akun/reset?token=`, `/akun` (orders with invoice links, profile, saved addresses, Ubah
  Password ends other sessions, Keluar); header link "Akun". Decision: an email already used by a Tamu or Manual
  customer cannot sign up; it gets a password through Lupa Password (a one-hour mailed link, which proves the
  email), so nobody claims another buyer's orders. Lupa Password answers 503 while mail is off. A signed-in checkout
  is linked to the account (whatever email is typed) and starts from the account's profile and first saved address,
  over what the browser remembered. Reset mail is delivered by `mailDeliver` after the answer; retries wait for the
  next delivery until the alarm also delivers mail (Phase 8).
- 2026-12-13: Phase 6 step 3. Customer detail: Login Sebagai Pelanggan (POST `/customers/:code/login-as` sets this
  browser's customer cookie for 2 hours, session marked with `staff_id`; `/akun` shows a banner) and Ubah Password
  (staff sets a password; the customer becomes Bisa Login, needs an email, and every session of it ends). Both go to
  the customer's Riwayat (migration `shopkit_0013_customer_events`).
- 2026-12-13: Phase 6 step 4, Phase 6 done. Reseller (migration `shopkit_0014_resellers`): groups at
  `/admin/reseller/list` (sidebar "Reseller"; `/admin/reseller/new` opens the form), Grup Reseller on the customer
  form and detail, product tab Reseller (shown once a group exists): per group the same ordered rules as Harga
  (conditions, minimum for grosir, price), stored in `shopkit_reseller_prices`. `buyerPrice` in pricing.ts: a
  member's group rule when one matches, else the normal rule; the normal price (or its harga coret, if higher) shows
  as harga coret; the cost stays the normal rule's. Applied to the product page (`resellerRules` in the island data,
  only the member's group), the cart, the checkout preview, and the order write (the group comes from the customer
  session). Not yet: list and catalog cards show normal prices; Edit Order adds products at the normal price.
- 2026-12-13: Phase 7 step 1. `discounts.ts` (pure): the seven types (Potongan Harga, % Diskon Produk with a
  maximum, Potongan Harga per Produk, Dapat produk gratis, Gratis Ongkir with an optional maximum, Potongan Ongkir,
  % Ongkir), conditions (Total Pembelian over the whole cart, Kuantitas over the chosen products, Metode Pembayaran,
  Pelanggan Terpilih by customer or reseller group, Produk Terpilih by product, katalog, or kategori, Jadwal, Aktif,
  Penggunaan Maksimal, Maksimal per Pelanggan), buyer-facing reasons (`whyNot`), and stacking: one coupon; a coupon
  that does not stack stands alone; without a coupon, the better of all stackable automatic discounts or the best
  single non-stacking one. Product discounts together stop at the products total, shipping ones at the shipping cost
  (nothing while the cost is unknown).
- 2026-12-13: Phase 7 step 2. Migration `shopkit_0015_discounts` (`shopkit_discounts`, id lists as JSON, coupon codes
  unique when set; `shopkit_order_discounts` keeps each order's discounts by name, code, amount, and whether it is a
  shipping one, so deleting a discount leaves orders alone; `orders.discount` is their sum). `discount-form.ts`
  (parse), `discount-admin.ts` (list, form, delete; `priceDiscounts` gathers usage, katalog membership, and kategori
  for `applyDiscounts`). `/admin/discount` (list with Nilai, Periode, Dipakai, Status) and
  `/admin/discount/new|edit/I-xxxxx` (Jenis Diskon, Batasi dengan Kondisi with customer and product search, Jadwal,
  Batas Penggunaan, Bisa digabung). The checkout preview takes the chosen shipping, payment, coupon, and email and
  returns the discounts, free products, and the coupons that fit; the summary has a coupon field and those coupons.
  The order write prices discounts again in the same step as the write (a coupon that no longer applies is a 422 on
  `coupon`, a different total a 409), stores them, and adds free products at Rp0 (they take stock and weight). Uses
  count orders not cancelled, expired, rejected, or failed; per buyer by account, or by email for a guest. Invoice and
  order detail list each discount after shipping. Known limits: Edit Order keeps the discount amount as it was; a
  shipping discount on an order Menunggu Ongkir stays 0 when staff set the cost later.
- 2026-12-13: Phase 8 step 1. `templates.ts` (pure): `renderTemplate` fills `{{ name }}` (spaces optional, case
  ignored; unknown names stay as typed so a typo shows; with `html`, values are escaped and line breaks become
  `<br>`). `orderVariables(order, {origin, timeZone, staffName})` gives Berdu's order variables from `AdminOrder`:
  lists are one item per line (`2 x Kaos (M, Hitam)`, `... = Rp100.000`), `processing_fee` is the kode unik,
  `confirm_payment_link` is the invoice link (the confirmation form is there), the address parts come from the
  region label, `tracking_code`/`tracking_code_courier` from the latest shipment, `weight` in kg. No template code
  existed on main or another branch to reuse.
- 2026-12-13: Phase 8 step 2. Migration `shopkit_0016_email_templates` (a row only for a template staff changed).
  `email-templates.ts`: Berdu's ten emails (Pelanggan: Selamat Sudah Mendaftar, Reset Password; Order: Invoice,
  Pembayaran Terkonfirmasi, Order Dikirim, Order Ditolak, Order Akan Expired, Peringatan Belum Dibayar; Staf: Order
  Baru, Konfirmasi Pembayaran) with Indonesian default texts, plain text with `{{ variables }}`. `notifications.ts`
  queues a template's email in the same transaction as the write it is about (checkout, buyer payment report, paid,
  reject, ship, signup, Lupa Password) and routes call `mailDeliver` after answering. Nothing is queued while mail is
  off or the template is off (Reset Password is always sent). Staff emails go to every active staff account's profile
  email. Staff actions take `sendEmail` (Kirim Email tick, on by default) for paid, reject, and ship. Tampilan > Template
  Email (`/admin/design/email`): list by group, editor with on/off, variables inserted at the cursor, Kembalikan ke
  bawaan, Kirim test email (the newest order's values, or a made-up order; "[Tes]" subject). Refund emails come with
  Phase 9; the expiring and unpaid emails need the alarm (next step). 
- 2026-12-13: Phase 8 step 3. Migration `shopkit_0017_order_reminders` (`origin`, kept from the checkout request so the
  alarm can write links; `expiry_warned_at`, `reminded_at`). The alarm (`expiry.ts`) wakes at the earliest of the next
  expiry, the next Order Akan Expired (Peringatan Expired before `expires_at`), the next Peringatan Belum Dibayar
  (Kirim Pengingat after `created_at`), and the next mail due (`nextMailDue`); it expires and sends reminders under
  the lock, then runs `deliverDue`. Each reminder is handled once, sent or not (mail off, template off, no origin on
  orders from before this step); a warning due before the order existed is skipped because it would arrive with the
  invoice. Only Belum Dibayar orders get reminders (not Menunggu Ongkir or Bisa Dikonfirmasi). After each delivery
  the routes point the alarm at a retry (`shopkitScheduleAlarm`). The expiry-only alarm tests turn the warning off.
- 2026-12-13: Phase 8 step 4. Laporan > Riwayat Email (`/admin/report/email`): the `mail_outbox` rows (the `mail`
  plugin keeps sent and failed mail 30 days, outside backups), tabs Semua / Terkirim / Menunggu / Gagal, search by
  recipient or subject, the kind from the ref (STAF, TES, buyer), the template and order, and a side sheet with the
  message, attempts, and last error. No shopkit table: the outbox is the record. Laporan's first page; Penjualan and
  others come in Phase 10.
- 2026-12-13: Phase 8 step 5, Phase 8 done. Migration `shopkit_0018_whatsapp_templates` (named messages, four
  examples seeded: Konfirmasi Pesanan, Info Pembayaran, Info Pengiriman, Terima Kasih). Tampilan > Template WhatsApp
  (`/admin/design/whatsapp`, add/edit in a sheet with the variable list, delete); Tampilan gets tabs (SectionNav) and
  its sidebar entry is `/admin/design`, which opens Template Email. Order detail: Kirim WhatsApp opens a dialog with
  every template filled on the server (`GET /orders/:number/whatsapp`, same variables as emails, `staff_name` is the
  staff member looking), to the buyer or the dropshipper; each opens `wa.me` in a new tab.
- 2026-12-13: Phase 9 step 1. Migration `shopkit_0019_refunds` (`refund_amount`, `refund_note` on orders). Payment
  actions `refund` (Total / Total Dikurangi Ongkir / Nilai Khusus, reason, Kirim Email; from Terbayar, Ingin Refund or
  Refund Ditolak), `reject_refund` (only Ingin Refund) and `cancel_refund` (back to Terbayar). Stock never moves.
  Total Dikurangi Ongkir keeps back only the shipping the buyer paid (shipping cost less shipping discounts), not the
  listed rate. Emails Order Sudah Direfund and Order Refund Ditolak, with variables `refund_total` and `refund_reason`.
  Order detail shows the refund (or the rejection) in the side column; the invoice says how much was refunded.
- 2026-12-13: Phase 9 step 2. Migration `shopkit_0020_returns` (`shopkit_returns`, one per order, and
  `shopkit_return_items`). Shipping actions `return` (Retur Semua / Sebagian of what was sent, kurir, resi, catatan;
  from Terkirim Sebagian, Semua Terkirim or Semua Sampai; gives Retur Dikirim) and `return_received` (with Kembalikan
  Stok: gives back only the returned pieces; when every piece came back the order is Belum Dikurangi). Kembalikan Stok
  on the detail then gives back only what is still out, and Kurangi Stok is refused after Retur Diterima. Page
  `/admin/order/return/:number`; the Pengiriman box shows the return and Retur Diterima. No Batalkan Retur (not in
  Berdu's notes); returns send no email.
- 2026-12-13: Phase 9 step 3. Migration `shopkit_0021_drafts`: drafts live in their own table as the form's JSON
  (`draft.ts` `DraftInput`), not as orders with a flag, so no order query (lists, expiry, reminders, kode unik,
  discount use, customer totals) has to leave them out. Numbers `DR<yymmdd><nn>` (counter per day). A draft may be
  saved unfinished; Tetapkan Order checks it with Edit Order's rules (`draftAsOrder`), then writes the order with the
  next order number, kode unik, expiry (Expired Setelah: store setting, a duration, or never), Tanggal Order, staff
  note, the chosen customer or a Tamu customer by email, optional Kurangi stok (reason Draft ditetapkan) and the
  invoice email, and deletes the draft. A reseller customer's draft is priced at the group price, as at checkout.
  `orderItems` and `stockShortage` came out of `editOrder` for this. Pages `/admin/order/draft/list`, `/new`,
  `/edit/:number` (Edit Order's parts reused); tabs Order / Draft on both lists.
- 2026-12-13: Phase 9 step 4. Duplikat on the order detail (`POST /orders/:number/duplicate`) makes a new draft from
  the order's items, customer, buyer, address, shipping (with its courier), payment, and dropshipper, then opens it.
  An item keeps its price as an override only when it is neither the normal price nor the customer's price today, so
  a copy follows current prices (and reseller prices) unless staff had set one by hand. Items of deleted products are
  left out and counted. Discounts, kode unik, and notes are not copied.
- 2026-12-13: Phase 9 step 5, Phase 9 done. `/checkout/new?p[0][id]=…&p[0][v]=g:o,…&p[0][c]=n&d=KUPON` (Berdu's
  checkout links, `checkout-link.ts`): the page's island replaces the browser's cart with the link's items and opens
  Checkout with the coupon applied. `v` pairs become the combination by group index (every group from 0 must be
  there); broken lines are left out, repeats merged, quantities capped at 1000; products or options that no longer
  exist show as in any cart. Option ids match only when the Berdu import (Phase 11) keeps Berdu's ids.
- Known: `tests/backup-lock.test.ts` (from main) twice timed out in a full run under load and passed alone (under 1 s)
  and on the rerun.
- 2026-12-13: Phase 10 step 1. `report.ts` (query, labels, store-date helpers) and `reports.ts` (DO). Laporan >
  Penjualan at `/admin/report/sales` (the sidebar's Laporan opens it; tabs Penjualan / Riwayat Stok / Riwayat Email):
  period presets or dates (up to 366 days; by day, or by month past 62 days), Data (Produk dikurangi Diskon, Harga
  Total, Laba dikurangi Diskon, Jumlah Order), payment / shipping / method filters (default: every order that did not
  fail), the main BarChart (`src/ui/BarChart.tsx` from main), and breakdowns by product, variation, customer, province
  (top 20). Item rows share their order's product discount in proportion. Per-product report at
  `/admin/product/detail/:code` (linked from the product form). Home: sales today and since Monday, Perlu tindakan
  (Bisa Dikonfirmasi, Belum Dikirim, Ingin Refund, linking to the filtered order list), Stok menipis (5 or less), and
  the setup checklist only while a step is left.
- 2026-12-13: Phase 10 step 2, Phase 10 done. `table-file.ts` writes a table as CSV (infaqlink's choices: `;`, BOM,
  CRLF, formula-like text prefixed with `'`) or XLSX (own writer: a stored zip with CRC32 and five XML parts, inline
  strings, bold frozen header; no dependency; checked with Python's zipfile and macOS Quick Look). `exports.ts` builds
  the tables: Order (the list's tab and `from`/`to`; one row per order, items joined), Produk Baru, Update Harga (price
  rules plus reseller rows), Update Stok, Update Berat (`500g`/`1kg`), Pelanggan. Download route
  `/api/admin/shopkit/export/:kind?format=csv|xlsx`; an Export menu on the order, product, and customer lists.
- 2026-12-13: Product archive (the last open item of Phase 2; the Phase 0 baseline box ticked, long true). Hapus on a
  product some order names archives it (`shopkit_0022_product_archive`, `archived_at`): hidden, out of the product
  list, Kelola Stok, katalog conditions, and exports; the order keeps its product link, so the order, reports, and
  Duplikat still find it. Tab Arsip lists them with Pulihkan (the product stays Tersembunyi until staff activate it);
  the form shows a banner and locks Visibilitas while archived. A product no order names is still deleted.
  Acceptance check against the tests: 1 (products, pricing, reseller tests), 2 (checkout, discount-checkout),
  3 (invoice.actions, order-payment, order-shipping incl. the buyer's resi, notifications), 4 (refund, return; now
  also asserts Riwayat Stok reasons), 5 (draft-order), 7 (checkout race) are covered; 6 waits for Phase 11 (its
  checkout-link half is done).
- 2026-12-13: Phase 12 opened with the user's picks (Label, Spesifikasi, Turnstile, then digital products; Phase 11
  put off). Step 1, Order Custom Labels: `label.ts` (pure: types, colours, parser), `labels.ts` (DO),
  `shopkit_0023_order_labels`. An order with no row in a set shows the set's default (computed, not stored, so a new
  default also applies to orders nobody labelled). Label page at `/admin/order/labels` (tab Label next to Order and
  Draft); the order's sidebar picks a status per set (Riwayat records it); badges and a label filter in the order list;
  Label filter in Laporan Penjualan; the order export takes the filter and gains a Label column.
- 2026-12-13: Phase 12 step 2, Spesifikasi Produk. `spec.ts` (pure), `specs.ts` (DO), `shopkit_0024_spec_tables`
  (tables of label/value rows; `shopkit_products.spec_table_id`, set null when a table is deleted). Page Produk >
  Spesifikasi (`/admin/product/specs`); the product form picks one under Kategori (`specTableId`, optional in
  `ProductInput`, so older callers still type-check); the product page shows it under Deskripsi.
- 2026-12-13: Phase 12 step 3, Captcha Checkout. Settings `shopkit.turnstileSiteKey` (public) and
  `shopkit.turnstileSecret` (type `secret`: encrypted, never shown again, cleared with the site key) in a section of
  the starter's Pengaturan aplikasi page; the only shopkit settings shown there, on purpose. The checkout route checks
  the token in the Worker before `shopkitCreateOrder` (`turnstile.ts`, from usecase/donations; Cloudflare's test
  secrets answer offline); an unreadable secret logs and leaves checkout open. `site/turnstile.ts` is the widget as a
  React hook with a callback ref (the Pembayaran step mounts later); Buat Pesanan waits for the token, and a failed
  order resets it. Checked in the browser with Cloudflare's test site key; keys removed afterwards.
- 2026-12-13: Phase 12 step 4a, digital products in the catalogue. `shopkit_0025_digital_products` (product `digital`,
  `digital_note`; `shopkit_digital_files`; order items' `digital` and orders' `digital_sent_at` for 4b/4c). Files
  upload to `/api/admin/shopkit/digital-files` (25 MB, any type) under private `d-` keys that /media never serves;
  dropped or deleted files leave R2 like images. Form: Tipe Produk Fisik/Digital in the sidebar; Digital swaps the
  Pengiriman card for a Produk Digital card (files, links, note), hides the Berat tab, and sets weight 0 and no stock
  tracking. Browser check comes with 4c.
- 2026-12-13: Phase 12 step 4b, digital checkout. Priced lines carry `digital` (0 grams); `cart.digitalOnly` swaps
  the courier list for one "Produk Digital" option (`shipping: 'digital'`, cost 0), drops Bayar di Tempat, and lets
  `parseCheckout` take no address. Such an order keeps no address or dropshipper, and its shipping status is
  'none' (Tidak Perlu). A mixed cart quotes couriers on the physical weight only. Order items snapshot `digital`.
  Drafts and Edit Order mark items with `markDigitalItems` (status 'none' when every item is digital, back to
  'unshipped' when a physical one joins). The checkout page asks for no address and skips the Pengiriman step.
- 2026-12-13: Phase 12 step 4c, digital delivery. Tandai Terbayar calls `deliverDigital`: it queues the new
  Produk Digital email (`order_digital`, variable `{{ digital_products }}` with download URLs, links, and notes),
  stamps `digital_sent_at`, and logs `digital_sent`. Files come from the products as they are now, so an updated
  file reaches earlier buyers. The invoice shows a Produk Digital section (a promise until paid; downloads, links,
  and notes once paid); `/invoice/:number/digital/:key?s=` streams a file only for the paid order that holds it
  (`private, no-store`, attachment). A refund ends access. Order detail has a Produk Digital row with Kirim
  Ulang. The checkout page skips the Pengiriman step and the shipping line for an all-digital cart.
  Browser check: product form with file, link and note; two-step checkout; invoice downloads; admin row.
- 2026-12-13: Phase 12 step 5, Pendaftaran Reseller. `/daftar-reseller` (404 while closed) asks visitors to sign in
  (`?next=` back), then shows the form (phone, kecamatan, staff's questions), "sedang diperiksa", the group once
  approved, or the reason after a rejection (with the form again). Pure rules in `reseller-signup.ts`, storage in
  `reseller-signups.ts`; migration `shopkit_0026_reseller_signup` (settings as one JSON row; applications keep each
  answer with its question text; one waiting application per customer). Open/closed is the public hidden setting
  `shopkit.resellerSignup`, so the footer shows "Daftar Reseller" without a query. Reseller menu gains tabs Grup /
  Pendaftaran / Formulir. Approving sets the customer's group. Emails: Reseller Disetujui, Reseller Ditolak, and
  staff's Pendaftaran Reseller (`queueCustomerMail` now sends staff templates to staff).
- 2026-12-13: Phase 12 step 6, Checkout Tertinggal. The checkout page posts `/api/shopkit/checkout/abandoned` when
  the buyer passes Data Pembeli (email or phone required); the record is keyed by a random token kept in the
  browser (`shopkit.abandoned`), updated in place, and removed when an order is made with that token or the same
  email. New records are throttled per visitor (20 per attempts window). Table `shopkit_abandoned_checkouts`
  (migration `shopkit_0027_abandoned_checkouts`) is a rowless table (left out of backups) and drops records after 30
  days. One reminder email (`cart_abandoned`, template kind `cart` with its own variables) goes out from the
  plugin's alarm after the delay in `shopkit.abandonedReminder` (default 3 hours, chosen on the Tertinggal page).
  `/checkout/pulihkan/:token` puts the cart and contact back and opens Checkout. Order gains a Tertinggal tab with
  WhatsApp, copy-link and delete.
- 2026-12-13: Phase 12 step 7, Bundle. Produk > Bundle holds packages of groups (`shopkit_bundles`, `_groups`,
  `_options`, migration 0028); `/paket` lists them, `/paket/<slug>` lets the buyer pick, and the home page shows four.
  In the cart a bundle is its picks, one line each with `bundle {code, key, group}`; `priceCart` checks the picks,
  keeps them at one quantity (pricing again when it changes one), and spreads the bundle's price over them, so stock,
  weight, discounts, reports, and refunds work on ordinary lines. Picks that no longer fit sell at normal prices and
  the cart page turns them into ordinary lines. Order items keep `bundle_name` and `bundle_key`. Reseller prices
  count before the bundle's cut. Drafts and Edit Order cannot add a bundle.
- 2026-12-13: Phase 12 step 8, Hak Akses staf. Sistem > Hak Akses gives each staff account full access or a list of
  permissions per action (`permissions.ts`, 32 in 6 groups); `shopkit_staff_access` (migration 0029) holds the limited
  ones, so an account without a row is full. The starter's new `adminAccess` hook asks `routeAccess` for every
  `/api/admin` request: a route without a rule is refused to limited staff (a test checks every shopkit route has one),
  which closes Staf, Pengaturan aplikasi, Logo, Backup, and the admin MCP tools. Payment actions and exports check more
  in their route; `/admin/order/print` checks itself. Without `product.cost`, cost prices and profit are removed from
  answers, and saving a product keeps the stored cost. The browser hides menus (`navVisible`), tabs, and buttons. Nobody
  can limit their own account; when no full account is left, the oldest active staff account counts as full.
- 2026-12-13: Phase 12 step 9, Halaman Tambahan. Tampilan > Halaman Tambahan holds text pages (`shopkit_pages`, migration
  0030; `page.ts`, `pages.ts`) shown at `/halaman/:slug`: in the footer, only by link (noindex), or hidden. The body is
  Markdown with a formatting bar, preview, and three sample texts whose `[...]` the store fills in. `renderPage` allows
  links inside the store and images uploaded to it, nothing from outside. Permission `design.pages`. `unusedMedia` uses
  EXISTS terms now: SQLite in a Durable Object refuses more than five terms in a compound SELECT.
- 2026-12-13: Phase 12 step 10, Pembayaran Online (Duitku POP). Payment method `online` (migration 0031 copies
  `payment_method` to a column with a wider CHECK; transactions in `shopkit_online_payments`). `duitku.ts` holds the API
  (from Duitku's official WooCommerce plugin: its docs site refuses automated reads), `online.ts` the flow: open a page,
  callback `/api/webhook/duitku` (`serverApi`; HMAC-SHA256 or the older MD5), the buyer's return, and the alarm for lost
  callbacks. Only Duitku's `transactionStatus` settles an order. A wrong amount becomes Bisa Dikonfirmasi, a payment on a
  cancelled order Ingin Refund, a second payment an event. Keys on Pengaturan aplikasi, on/off and Uji Koneksi on
  Pengaturan > Pembayaran. Tested with a mocked Duitku; the real sandbox was only asked with a fake merchant code
  ("Merchant not found").
- 2026-12-22: Phase 14 opened (PO List, spec approved by the user with one change: a period may also be shown to every
  store visitor with an invitation to become a reseller). Step 14a: `po.ts` (pure: input, phases, what is locked in each),
  `po-admin.ts` (DO), migration `shopkit_0033_po_periods` (`shopkit_po_periods`, `shopkit_po_items`), admin pages
  `/admin/po/list`, `/new`, `/edit/:code`. Only draft, published, payment, finished, and cancelled are stored; Terjadwal,
  List dibuka, and List ditutup follow from the clock. A product named by a period is archived instead of deleted.
- 2026-12-22: Phase 14 step 14b. `po-list.ts` (DO): a partner's list, quota and maximum, staff reductions, unmet demand,
  the note at closing (alarm; `settled_at`), and the store's PO. Migration `shopkit_0034_po_entries`. Pages `/akun/po`,
  `/akun/po/:code` (island `site/PoFill.tsx`), `/po/:code`, `/admin/po/detail/:code`; permission `po.lists`. A line is saved
  with the quantity the page showed, so an old page cannot undo a reduction. Members keep their own id and name: a customer
  with a running list cannot be deleted, later their list stays. Checked in the browser on desktop and phone.
- 2026-12-22: Phase 14 step 14c. Staff open payment on the recap (`pay` action; also moves the deadline). Checkout takes `po`:
  `poCheckout` in `po-list.ts` checks the partner, deadline, and what is left inside `createOrder`; `/akun/po/:code/bayar`
  (`site/PoPay.tsx`) picks quantities and reuses `CheckoutPage`. Migration `shopkit_0035_po_orders` (`po_entry_id` on order
  items). List items keep no `stock_rule_id`, so no order action moves the shop's stock; free gifts still come from it. An
  expired order cannot be marked paid once its quantity is taken; paid online then, it becomes Ingin Refund. What a partner
  fills in is called "List Komitmen" (user, 2026-12-22).
- 2026-12-22: Phase 14 step 14d. `po-follow.ts` (DO): extensions, staff actions, and what blocks cancelling and Selesai (the 409
  names the orders, `PoFailure.orders`). Migration `shopkit_0036_po_followup`. The recap is split over `PoDetail`, `PoPartners`,
  and `PoActions`. "Bisa ditindak" is computed from the clock. One product's refund in a paid order is `refund_amount` on its
  order item (`refund_item` action): shipping, print, `salesReport`, Home, and the order export leave it out. An order paid
  online after it was cancelled or rejected no longer takes from the list. `po.sample.ts` sets up a period for tests.
- 2026-12-22: Phase 14 step 14e. `po-mail.ts` (DO) queues the four PO List emails; the alarm sends reminders (`remind_at` on the
  period, `reminded_*_for` on each partner). Migration `shopkit_0037_po_mail`. The period keeps the store's `origin` for links;
  a period published before this step gets it at the next staff action. Fixed from 14d: `shopkitActPo` dropped its `notify`, so
  orders rejected by a cancellation were never mailed; the PO Dibatalkan email now covers them.
- 2026-12-22: Phase 14 step 14f; the phase is complete. `po-results.ts` (DO) computes a period per partner and product from its paid
  orders; Selesai stores it in `shopkit_po_results` (migration `shopkit_0038_po_results`), which comparing periods reads, and
  `refreshPoResults` stores it again after a refund, its undoing, or a late payment. One period's report is always computed live.
  Closing also records the normal price (`normal_price` on entries) to tell the discount. Screens `PoReport` and `PoPeriodReport`,
  API `po-report` and `po-report/:code` (`?format=csv|xlsx` for the file); profit is left out on the server without `product.cost`.
- 2026-12-26: 0.1.1, three fixes after the first release. (1) A new store's Home asks `regions/sync?first=1` by itself; the server
  runs it only without data and at most once an hour (39,000 rows written, measured with the real file). `deliveryNeeds` tells Home
  what is missing (`DeliveryNotice`), `CheckoutPreview.delivers` tells the buyer, and the public kecamatan search answers 503
  uncached without data. (2) `sendsEmail` decides every email promise on buyer pages. (3) Checkout says what Checkout Tertinggal
  keeps; the alarm now removes it after 30 days (before, only the next record or a visit to the list did). No migration.
- 2026-12-26: released as `shopkit/v0.1.1` at `1a49621359`.
- 2026-12-26: Phase 15 opened (Paket A), documents only: SPEC section "Paket A" with 29 checks, Berdu's Apps pages in
  `research/berdu-notes.md`. Found on the way: admin cannot make checkout links; no tracking link for a resi exists though SPEC
  promised it; `/checkout/new` drops `utm_*`; an order does not record that it came from a draft (`source` is always `store`).
- 2026-12-27: the user approved SPEC "Paket A" with all five recommendations. 15a (Lacak): `tracking-link.ts`, migration
  `shopkit_0039_tracking_url`. Each courier's own site was opened in Chromium with a made-up number: eight take it from the address
  (J&T, AnterAja, Pos Indonesia, TIKI, Ninja, Lion Parcel, SPX, ID Express), three do not (JNE, SiCepat, Wahana), so Lacak opens
  their page and copies the number. TIKI answers 403 to a headless browser, not to a normal one. Wahana's form sends
  `?noresi=`, but only with its captcha; without it every number, right or wrong, may read "Resi tidak ditemukan", so it is not used.
- 2026-12-27: 15b (Checkout Links), browser only: no table, no new API route. Warnings come from `priceCart`, so they say what the buyer
  will see. The menu Apps opens with this one tab; Pelacakan (15g) and Google Merchant (15i) join it in `APP_LINKS`, `PAGES`, and
  `MENUS`. A new menu also needs its group and place in `src/project/config.ts`, or it lands beside Home.
- 2026-12-27: 15c (sitemap and robots). `discoveryCacheOf` in `cache.ts` is the separate cache; the feed (15i) joins it. The list names the
  writes that do **not** clear it, so a write added later clears it by default. Rows measured with 500 products: 517, plus about 500 for
  an automatic catalog (3,018 in all before it stopped building cards). Tests that read `/sitemap.xml` call `forgetSitemap()` first:
  the Worker's copy lives across tests.
- 2026-12-27: 15a to 15c accepted by the user and pushed (`1be6e681a0`). 15d (reviews, server side): `review.ts`, `reviews.ts`, migration
  `shopkit_0040_reviews`, `reviews` on `StoreInvoice`, `api/shopkit/invoice/[number]/review` (PUT, DELETE), `api/admin/shopkit/reviews`.
  Refund Ditolak counts as "anything else", so it is closed. A product with a review was in an order, so deleting it archives it and
  its reviews stay. `po.sample.ts` got `restored(read)`: what a restored backup holds, for any test.
- 2026-12-27: 15e (reviews in the store). `site/reviews.tsx` (server: stars and texts), `site/ReviewForms.tsx` (a second mount point,
  `#shopkit-reviews`, on the invoice page), `routes/public/produk/[slug]/ulasan.tsx`, `json-ld.ts`. The review writes are in
  `NON_STOREFRONT_WRITES` and change the cached cards themselves (`refreshStars`): the lists read no product again.
- 2026-12-27: 15f (reviews in admin). `admin/Reviews.tsx`; `when` on a `SectionLink` hides a tab of a feature that is off; `review_link`;
  migration `shopkit_0041_review_template`. Seen in Chromium on a throwaway copy, 1280 and 360 px: a guest reviews two delivered
  orders, stars on the card and product page, staff hide with a reason, reply, and show again, two limited staff accounts, and the
  feature off (no trace in the store or admin) and on again.
- 2026-12-27: 15d to 15f accepted by the user and pushed (`01f3cb409b`). An order with status Refund Ditolak can now be reviewed
  (SPEC, Paket A, decision 11).
- 2026-12-27: 15g (tracking, base). `tracking.ts` (pure), `marketing.ts` (Durable Object), `site/tracking.ts`, `tags` on `storePage`
  (`true`, or `'apart'` for Checkout), `/admin/app/tracking`, permission `settings.marketing`; no migration. `shopkitPageFrame` replaces
  two calls per storefront page with one. Checked with the real tag libraries (downloaded once, served from disk) and every other
  request answered by the browser, so nothing was sent: TikTok's tag sent a saved address, the text of a clicked button, from Checkout.
  Hence the frame `/checkout/pelacakan`. TikTok's stub from the donations branch was not TikTok's; the one here follows its base code.
  TikTok's own list of standard events names the purchase event `Purchase` (help article "Standard Events and Parameters"), with
  `content_id`, `content_type`, `content_name`, `quantity`, `price` in `contents`, and `value`, `currency` ("Custom events").
- 2026-12-27: 15h (tracking, shop events). `site/track.ts` (islands say what happened; nobody listens on a page without tags),
  `site/purchase.ts`, `shopkitCountPurchase`, `/terima-kasih`, migration `shopkit_0042_tracked_at` (default 0, so no row is rewritten).
  TC-21 in Chromium with the real tag libraries, all other hosts closed: nothing before Izinkan or after Tolak; each event of the
  table once, from search to a paid bank transfer at 360 px (at 1280 px: a bundle, and agreeing in the middle of Checkout);
  Purchase once with a phone and a laptop on the same invoice, and none from staff's browser; no buyer
  data, order number, or secret in any address, body, or referrer. GA4 sends what it holds when a page closes, which Playwright's
  routing does not see: the check also logs `fetch`, `sendBeacon`, XHR, and images as they are called.
- 2026-12-27: 15i (product feed). `feed.ts` (pure), `feeds.ts` (Durable Object), `/feed/<token>.xml`, `/admin/app/googleShopping`, three hidden
  settings, no migration. `/produk/:slug?v=` chooses the combination on the server and in the buy box (`startChoice`), and its structured
  data comes from the feed's own `offerOf`. `plainText` no longer drops hyphens inside words ("38-42"), which the page descriptions had too.
  **Measured** locally (production build in workerd on an 8-core Mac, CPU of the whole process, 500 products with 4 combinations and 3
  images = 2,000 items): 800-character descriptions, 3.4 MB: rebuild 35 to 37 ms, from memory 7 ms, of which about 2 ms is any request.
  1,000 products with 5,000-character descriptions, 3.9 MB: rebuild 50 to 55 ms, from memory 7 ms. Before the description was cut at 1,000
  characters: 12.7 MB, 70 to 74 ms and 13 ms. Rows: 12,026 (20,497 with lists of ids instead of ranges). **Estimated, not measured**: the
  same on Cloudflare's own computers, and whether the Free Plan's 10 ms hold inside a Durable Object; local workerd enforces neither.
  So 2,000 stays, and about 500 items is the fallback (TC-29, 15j).
  **robots.txt** no longer closes `/feed/`. Google: "Don't block the user-agents "Googlebot" and "AdsBot-Google" from the directory containing
  your product data source" (https://support.google.com/merchants/answer/14991445). Meta does not answer it: neither
  https://developers.facebook.com/documentation/ads-commerce/catalog/guides/scheduled-feeds nor its crawler page
  (https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers) says whether the catalog's fetcher obeys robots.txt.
  Neither does TikTok, which only lists addresses to let through
  (https://ads.tiktok.com/help/article/list-of-catalog-product-issues-and-suggested-actions).
  Price for a Jumlah Minimal: Google asks for the price of the smallest quantity (https://support.google.com/merchants/answer/6324371).
- 2026-12-30: `0.2.0` released: tag `shopkit/v0.2.0` on `7d02cbc37b`, the Release workflow succeeded.
- 2026-12-31: SPEC "Paket B" (draft) and Phase 16 written from the user's outline; documents only. Research: Berdu's changelog and help center and a
  publisher's public partner guide (`research/berdu-notes.md`, `research/partner-program-notes.md`). Found in the code while designing: "Semua Sampai" exists only
  when staff press it, so arrival needs a day count; an expired order can still become Terbayar (Duitku's late answer), after its balance went back;
  a Bayar di Tempat order refused at the door can be neither rejected nor refunded, so its return gives the balance back.
- 2026-12-31: the user approved Paket B with every recommendation, and added commission by hand (TC-67). Own purchases known only from a typed email or
  phone are withheld without a word (TC-68). Reading the code again for `phases/F16-paket-b.md` closed three gaps in the SPEC (its decision 18).
- 2026-12-31: Phase 16 step 16a done (local commit pending push). Added `turnover.ts` (pure `netOf`, `arrivedDay`, `readyAt`), `settle.ts` (`settleOrder` returning whether it wrote, and `recount`), migration `shopkit_0043_turnover` (no backfill; partial index `WHERE earns = 1 AND ready = 0 AND ready_at IS NOT NULL`), and hidden settings `shopkit.arrivalDays` (3–60, default 14) and `shopkit.waitDays` (0–60, default 7). `deleteCustomer` now clears `shopkit_turnover.customer_id = NULL`. `upgrade.test.ts` splits `ADDED_AFTER_0_2_0` out of 0.1.1/0.2.0 and adds TC-64 (`0.2.0` -> `0.2.0 + 0043`). Tests in `turnover.test.ts` (TC-31 written red first, seed 20261231; TC-32 and TC-33 with hand-written expected values and timestamps). Removing each of the four critical call sites made TC-31 fail: `paymentAction` (step 2), `shippingAction` (step 3), `applyTransaction` (step 1), `requestRefund` (step 4). SQL audit in `src/features/shopkit`:
  - `UPDATE shopkit_orders SET`: `orders.ts` (`createOrder` 187/189, `reportPayment` 314, `cancelOrder` 331, `requestRefund` 349 -> all call `settleOrder`); `order-admin.ts` (`saveStaffNote` 190, `takeStock` 198, `stockAction` 511/515, `markPrinted` 526 -> no turnover effect; `markPaid` 204 -> settled by callers; `paymentAction` 241/244/288/292/300/314/322/330/349/351/362/363/372, `shippingAction` 397/479, `editOrder` 649 -> all call `settleOrder`); `online.ts` (`applyTransaction` 109/114/122/126 -> calls `settleOrder`); `expiry.ts` (`sendReminders` 50/57 -> no turnover effect; `expireDue` 81 -> calls `settleOrder`); `drafts.ts` (`finalizeDraft` 142 -> calls `settleOrder`); `customers.ts` (`deleteCustomer` 117 -> clears `shopkit_turnover.customer_id`); `digital.ts` (`markDigitalItems` 16/17 -> only called by `finalizeDraft`/`editOrder`, which settle; `deliverDigital` 51 -> no turnover effect); `labels.ts` (73 -> `updated_at` only); `marketing.ts` (48 -> `tracked_at` only); `migrations.ts` (361/726 -> historical); remaining hits are `*.test.ts`.
  - `refund_amount =`: `order-admin.ts` (314/330 on `shopkit_orders`, 348/361 on `shopkit_order_items` -> all inside `paymentAction`, which settles; 121/329/332/345/358 -> reads/checks only); `exports.ts` (105 -> read-only).
- 2026-12-31: Refund Ditolak (`refund_rejected`) can now be packed and sent like a paid order (user approved). Centralized in `order.ts` (`SHIPPABLE_PAYMENT_STATUSES`, `SHIPPABLE_PAYMENT_SQL`, `canSendPayment`) and used in `order-admin.ts` (`shippingAction`, `TABS.unshipped`), `reports.ts` (`homeFigures.needs.unshipped`), `admin/OrderShipping.tsx` (`canShip`, `payable`), and `admin/OrderList.tsx` (`packable`); `OrderFulfill.tsx` and the row Kirim Barang action reuse `canShip`. Audit of other `payment_status = 'paid'` checks left as is: `order-admin.ts` `DONE` (`paid` + `none` digital orders), `TABS.paid` (exact Terbayar tab), `TABS.succeeded` (Berhasil tab); `digital.ts` and `OrderDetail.tsx` `DigitalRow` (digital delivery/resend, not physical shipping); `orders.ts` `requestRefund`/invoice `can.refund` (requesting a refund again is not sending); `tracking.ts` `countsNow` (purchase pixel); `po-list.ts`, `po-results.ts`, `customers.ts` `SPENT`, `reports.ts` `PAYMENT_WHERE.paid`, `review.ts`, `OrderPayment.tsx`, and `OrderItemRefund.tsx` already include `refund_rejected`; `print.tsx` prints any status; `exports.ts` follows `TABS.unshipped`. Stock is only taken when `stock_status = 'not_reduced'`, so sending a `refund_rejected` order never takes stock twice. Tests added in `order-shipping.test.ts` (seen red first).
- 2026-12-31: Phase 16 step 16b done (local commit `caca8cdabf`, not pushed). Added `ledger.ts` (sole writer, allowlisted table, running `after`), `points.ts` (periods, accumulation, `settlePoints`, idempotent per-customer `closeCustomerPeriod`, `runPointsAlarm`, `pointsDue`, settings, `customerPoints`, `adjustPoints`), migration `shopkit_0044_points` (`shopkit_point_periods`, `shopkit_point_entries`, `shopkit_settle_jobs`), and 7 hidden settings. Integrated into `settle.ts` (pre-close before marking `ready = 1` or post-closing refunds, `countFrom` for the `count` job, `pointsWhen === 'paid'`), `expiry.ts` (`pointsDue` + `runPointsAlarm`), `customers.ts` (`deleteCustomer` clears `shopkit_point_entries.customer_id`), `cache.ts` (`NON_STOREFRONT_WRITES` and `NON_DISCOVERY_WRITES`), `plugin.ts` (4 RPCs; wrapped `shopkitOrderShippingAction`, `shopkitRequestRefund`, and `shopkitSavePointSettings` in `expiry.rescheduled`), and `upgrade.test.ts` (`shopkit_0044_points` in `ADDED_AFTER_0_2_0`). Tests in `points.test.ts` (11 tests, red first; TC-34 to TC-38, TC-42) and TC-31 extended to points + running-sum invariant. Measured `settleOrder` row cost on one paid order: points off = 7 read / 2 written; points on (`when: 'paid'`, open period) = 23 read / 5 written. Six intentional rule breaks caught by tests: per-order `CAST(net/? AS INTEGER)` floor (TC-34), dropping `AND kind = 'order'` (TC-38), dropping `AND ready_at < ?` in `preReady` (TC-36), removing pre-close check in `settleOrder` (TC-36), ignoring `usable_until` in `isPeriodUsable` (TC-36), skipping `last_day = today` on non-expiring rate change (TC-42).
- 2026-12-31: Phase 16 step 16b review fixes A–G (local commit `9df7110b3b`, not pushed): (A) `usable_until` is now inclusive (e.g. 31 January usable through 23:59; closes at start of 1 February) in `isPeriodUsable`, `isPeriodPastClosing`, `closeCustomerPeriod`, `pointsDue`, and `runPointsAlarm`; (B) `findOrCreatePeriod` prevents overlapping periods and expands a single open-ended period backwards on out-of-order paid dates; (C) switching points off drops pending `count`/`rate` jobs; (D) changing `pointsPer` on an empty open period queues a batched `rate` job to settle already-ready rows; (E) `adjustPoints` allows adding points to a negative balance (only minuses cannot end below 0); (F) `shopkitAdjustPoints` wrapped in `expiry.rescheduled`; (G) `pointsFrom` only accepts today, 1 January of this year, or the unchanged stored date. Extended `assertPointLedgerInvariant` (points.test.ts and TC-31) to check no overlapping periods and at most one open-ended period, and added a 180-step randomized fuzz test across two year ends (`points-fuzz seed=2026123102`, passed). User decided (SPEC decision 19): an order paid while points were on still gives points when it becomes ready after switching off; orders paid while off earn nothing.
- 2026-12-31: Refund Ditolak (`refund_rejected`) is now treated like Terbayar for digital products and order tabs (user approved). Added `PAID_ACTIVE_STATUSES`, `PAID_ACTIVE_SQL`, and `isPaidActive` in `order.ts` (reused by `SHIPPABLE_PAYMENT_STATUSES`). Updated `digital.ts` (`deliverDigital`, `resendDigital`, `digitalDownload`), `orders.ts` (`invoiceDigital`), `admin/OrderDetail.tsx` (`DigitalRow`), and `order-admin.ts` (`DONE`, `TABS.succeeded`). Tests added in `digital.test.ts` (seen red first).
- 2026-12-31: Phase 16 step 16b follow-up (rate job while points are off). In `points.ts` `savePointSettings`, queued the `'rate'` job whenever `input.per !== prevPer` on an empty open period regardless of `input.enabled`, and changed switch-off cleanup to delete only `kind = 'count'` so orders paid while points were on still pick up a rate change per decision 19. Added Test I in `points.test.ts` (seen red first, then green). Expanded the randomized points fuzz test to 6 seeds in the default suite (`2026123102`, `7524`, `8310`, `7131`, `7262`, `7393`; `7524` at step 71 and `8310` at step 89 were the exact two seeds failing before the fix). A one-shot sweep of 65 seeds (`7000 + i * 131` for `i = 1..64`, plus `2026123102`) had 0 invariant failures (64/65 passed everything; `seed=9358` passed all 180 invariant steps and only stopped at 2028-01-07 before the Feb 1 clock assertion).
- 2026-12-31: Phase 16 step 16c done (rewards, server side). Design written in `phases/F16-paket-b.md`; user approved SPEC decisions 20 (`Ditolak` allowed from `Disetujui` as well as `Menunggu`, returning points and stock once) and 21 (window and yearly caps count requests, not `qty`). Added `rewards.ts` (reward/window CRUD, redemption state machine with atomic points+stock reservation and `idempotencyKey`, `REJECTABLE_STATUSES`, `LIMIT_COUNT_SQL`, `maskBankNumber`, `pointsExpiringDue`/`sendPointsExpiringNotices` 50 per alarm step with no loop when mail/template/origin is off), migration `shopkit_0045_rewards` (rebuilds `shopkit_point_entries` preserving rows/ids/indexes to allow `redeem`/`redeem_return`, adds `shopkit_rewards`, `shopkit_reward_windows`, `shopkit_redemptions`, `shopkit_redemption_points`, `shopkit_point_expiry_notices`), 3 hidden settings (`pointsOrigin`, `rewardSchedule`, `rewardYearMax`), and 5 email templates (`points_expiring`, `redemption_approved`, `redemption_rejected`, `redemption_done`, `staff_redemption_new`; hidden in `listEmailTemplates` while points are off). Extracted shared `usablePointsOf` in `points.ts` so `customerPoints.totals.usable` and `redeemReward` both cap at `max(0, sum(usable balances))` (e.g. `-10` and `+50` = `40`). Refused customer cancel while points are off (SPEC updated). Updated `customers.ts` (`deleteCustomer` refuses while `waiting`/`approved`, erases bank/address snapshots after settling), `cache.ts`, `plugin.ts` (new RPCs; `rescheduled` on alarm-moving writes), `admin/EmailTemplates.tsx`, and `upgrade.test.ts` (`0045` in `ADDED_AFTER_0_2_0`, rebuild test with non-contiguous ids, pre- and post-0045 backup dump/restore). Tests in `rewards.test.ts` (20 tests, red first; TC-39 to TC-41, privacy, emails, negative refund, cache, row cost, 6-seed fuzz test). Measured `redeemReward` row cost: 20 read / 15 written. One-shot 64-seed sweep passed 64/64; 5 shifted clocks (`2026-12-31 23:59`, `2027-01-01 00:01`, `2027-01-31`, `2027-02-01`, `2028-02-29` WIB) passed 54/54. Six intentional rule breaks caught (strengthened closed-period cancel test to catch #4 returning into a closed period).
- 2026-12-31: Phase 16 step 16c review fixes P1–P9. (P1) `savePointSettings` now updates unclosed empty future periods (`first_day > today`) too so a pre-created window never freezes old rate/`Berlaku sampai`, handles switching to `tidak hangus` without overlap (documented in `F16-paket-b.md`), and `saveRewardWindow` accepts only this year or next year for new windows; (P2) added `stock_taken` to `shopkit_redemptions` in unpushed `0045` so reject/cancel restores only stock actually deducted; (P3) `saveReward` requires matching `seenStock` whenever changing stock (409 `"Jumlahnya baru saja berubah. Muat ulang halaman."`); (P4) `storeRewards` masks bank numbers and omits addresses during staff `Login Sebagai Pelanggan` sessions; (P5) `savePointSettings` checks `pointsUntil` only against editable empty periods (periods with entries keep their own `usable_until`); (P6) `closePastPeriodsForCustomer` runs before spending in `redeemReward`, and `customerPoints`/`storeRewards` fold negative unclosed past-closing balances into `totals.usable`; (P7) unified email validation on `isAddress` from `@/features/mail/contract` across `notifications.ts` (filtering inside `send()`), `abandoned.ts`, `abandoned-cart.ts`, `customer.ts`, `order.ts`, and `rewards.ts`, with cursor scanning in `pointsExpiringDue`/`sendPointsExpiringNotices` so invalid addresses never crash or stall batches; (P8) `Poin Akan Hangus` skips customers whose effective usable total `<= 0` and caps `points_amount` at the usable total; (P9) `saveRewardWindow` validates bounds, year, and overlaps before calling `findOrCreatePeriod`, and refuses moving a window with existing requests to another period. Extended fuzz test (future windows, settings changes, limited↔unlimited stock using `stock_taken` invariant): 64/64 passed; 5 shifted clocks passed 63/63. `redeemReward` row cost: 23 read / 15 written.
- 2026-12-31: Phase 16 step 16c review fixes L and C. (L) Kept strict `isAddress` for newly written/changed emails and all mail queueing, while restoring loose lookup (`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`, `looseEmail` in `order.ts` / `validLookupEmail` in `customer.ts`) for `login`, `requestReset`, and unchanged stored emails in `saveCustomer` (`PUT /customers/[code]`), `editOrder` (`PUT /orders/[number]`), `finalizeDraft`, and signed-in `createOrder` (`POST /checkout`); `saveAccount` never writes email, `reseller-application` takes no email, `abandoned-cart` keeps `isAddress` (drops un-emailable address if phone present), and there are no CSV import routes. Tested all 9 paths in `rewards.test.ts`. (C) Added `warn_done_day`, `warn_pass_day`, and `warn_after_id` to `shopkit_point_periods` in unpushed `shopkit_0045_rewards`; `pointsExpiringDue` reads only `shopkit_point_periods` (`O(periods)` — 13 read / 0 written at 1,000 and 5,000 customers vs 8,018 read before), answers `now` only while a day's pass is unfinished, else start of the next day stopping at `usable_until`; `sendPointsExpiringNotices` resumes from `warn_after_id` in 200-customer index chunks (covering index `shopkit_point_entries_period`), loads open periods once outside the loop, and notifies customers who gain points after a finished pass on the next day. Full row-cost table (1,000 and 5,000 customers, including `closingStep`, `countStep`, `readyStep`, `dueReadyStep`, `rateStep`, `usablePeriodsOf`) in `F16-paket-b.md`. Note: `closingStep` scans the period on each 200-customer batch (7,415 read at 1,000; 31,415 read at 5,000; once a year). 64/64 fuzz sweep and 5 shifted clocks (65/65) passed.
- 2026-12-31: Phase 16 step 16d part 1 done (admin server side; no UI yet). `origin/usecase/shopkit` pushed at `a377f9f83f` (`0043`–`0045` untouched). Added migration `shopkit_0046_count_pacing` (`next_at`, `day`, `done_today`, `done_total`, `total` on `shopkit_settle_jobs` and partial covering index `shopkit_orders_paid_at`), `points-contract.ts`, permissions `point.view`/`point.redeem`/`point.edit`/`point.manage` (each includes `point.view`; no limited staff gets any by default), all admin API routes under `/api/admin/shopkit/` (`points`, `points/count-preview`, `rewards`, `rewards/order`, `rewards/schedule`, `rewards/[id]`, `reward-windows`, `reward-windows/[id]`, `redemptions`, `redemptions/[code]`, `customers/[code]/points`, `customers/[code]/delete-info`, `orders/[number]/refund-preview`), `HomeView.redemptionsWaiting` (omitted when off and 0 waiting), Ubah Poin rate limit (10/15m per customer), paced `count` job (200/step, 1 min apart, 8,000/day continuing next day without delaying expiry/PO/mail/ready points), keyset-paged formula-safe exports (`points`, `redemptions`), and privacy fix hiding `bankOwner` and `address` whenever `!full` (list always masked, search excludes bank/owner/address; `point.redeem` required for full detail and export). Refund preview uses `order.refund` only (per SPEC) and reuses `resolveOrderRefund` + `netOf`. Row costs (1,000 customers, 5,000 orders, 1,000 redemptions) in `F16-paket-b.md` (dropped unused `LEFT JOIN` on `listRedemptions` count: 2,040 -> 1,040 read). Tests in `points-admin.test.ts` (TC-30, TC-62 with auto-discovered route guard, TC-63, privacy, concurrency, pacing, refund preview, 5,001-row export).
- 2026-12-31: Phase 16 step 16d part 1 review fixes (M1–M3, O1, V1, N1, F1, J1, plus audit). (M1) Added `rewards WHERE image = ?1` to `unusedMedia` (`products.ts`), returned `unusedImages` from `saveReward`/`deleteReward`, and called `removeUnused` in `rewards/[id].ts`; (M2) added `point.manage` to `POST media` in `permissions.ts`; (M3) validated reward `image` with `MEDIA_KEY` in `parseRewardPayload` and reused it as the single validator inside `saveReward`; (O1) `PUT rewards/:id` never touches `position`, new rewards append last, and `rewards/order` requires the exact full id list (409 otherwise); (V1) `refund-preview` omits `currentBalance`/`nextBalance` without `point.view`; (N1) `pointsMinus` now measures only how much this refund pushes the signed usable total across all open/unclosed periods further below zero (`max(0, min(0, usableBefore) - (usableBefore - pointsLost))`); (F1) while points are off, `redemptions`, `export/redemptions`, `HomeView.redemptionsWaiting`, and detail routes stay open only while a request is `waiting` or `approved` (`hasOpenRedemption`); (J1) switching off mid-count saves a `count_stopped` marker row (ignored by `pointsDue` and `busy`, exposed as `countStopped` on `GET /points`, cleared on next start/finish) with zero spinning and no double counting when resuming. Removed unused `points`/`redemptions` branches from `exportTable`. Audit fix: `deleteResellerGroup` strips the deleted group id from `shopkit.pointsFor`.
- 2026-12-31: Phase 16 step 16d part 2 done (admin screens). Enriched `GET /api/admin/shopkit/access` with `pointsOn` and `pointsOpen` (`pointsOn || hasOpenRedemption`) so public pages stay untouched; added `pointsOn()`, `pointsOpen()`, `refreshAccess()`, and `usePointsState()` to `access-client.ts` (updated `staff.test.ts` expectation). Added `today` and `timeZone` to `PointSettingsView` (`points.ts`). Updated `permissions.ts` (`PAGES`, `MENUS`), `client.ts` (`href` + `navVisible` hides `/admin/customer` when `target === '/admin/customer/redemption' && !pointsOpen()`), and `SectionNav.tsx` (`APP_LINKS` always lists Poin Loyalitas; exported `CUSTOMER_LINKS`). Built `admin/points-ui.ts` (pure helpers), `admin/PointsSettings.tsx` + `routes/admin/app/points.tsx` (off view with `count-preview`, Aturan with empty-group warning & next-period hints & paced progress & stopped notice, Hadiah with `ImagesField max={1}` & 409 state-preserving reload & sticky header/footer dialog, Jadwal with windows & request-count note), `admin/RedemptionList.tsx` + `routes/admin/customer/redemption.tsx` (filter, search, 20/page, detail sheet with privacy masking explanation, Setujui/Selesai/Tolak with consequence text & reason), `admin/RefundPointsWarning.tsx` (debounced 350 ms, aborts stale, never blocks submit) wired into `OrderPayment.tsx` and `OrderItemRefund.tsx`, `Home.tsx` (`redemptionsWaiting`), `CustomerList.tsx` (`CUSTOMER_LINKS` only when `pointsOpen()`, `points` export only when `pointsOn()`), and `CustomerDetail.tsx` (Poin card when `point.view && pointsOn()`, Ubah Poin dialog, delete-info warning/refusal dialog). Pure unit tests in `points-ui.test.ts` (4 tests). Verified in Chromium at 1280 and 360 px (light and dark) on throwaway copy (port 5197, 48 screenshots, 0 console/page errors, 0 360 px overflows), including Refund Ditolak tab/detail/fulfill; fixed RewardDialog footer clipping, 360 px masked bank wrapping, and inline `Alasan ditolak` alert after visual inspection. Row costs before/after recorded in `phases/F16-paket-b.md`.
- 2026-12-31: Phase 16 step 16d part 2 review fixes (P1–P8). (P1) `customerPoints` (`points.ts`) now always includes the running period covering today (even when no DB row exists yet, projected without writing, `periodId: null`, `running: true`; works for yearly, `tidak hangus`, and brand-new customers); `AdjustPointsDialog` defaults to the running period and warns when an older open period is selected (shows its `usableUntil`). Test added red-first in `points-admin.test.ts`. (P2) `PointsSettings.tsx` `RewardsTab` and `ScheduleTab` move action buttons onto their own right-aligned row on phones (`flex-col sm:flex-row`) with `break-words`; checked at 360 px with 60-char name, `1.000.000` points/stock, and `Disembunyikan` badge. (P3) `AdjustPointsDialog` handles 409 like `RewardDialog`: keeps typed text, auto-refreshes fresh balance into `seen`, strips `"Muat ulang halaman."`, and offers `"Muat saldo terbaru"`. (P4) `Masa tunggu` is shown only when `"Setelah pesanan sampai"` is selected (keeps stored `waitDays` when hidden). (P5) Plain shop-owner Indonesian across new copy (`points-ui.ts`, `PointsSettings.tsx`, `RedemptionList.tsx`, `CustomerDetail.tsx`): removed `"baris ditulis"` and `"di latar belakang"`, `"Belanja per poin"`, `"Diubah staf"`, `"dikembalikan"`, `"catatan poin"`, `"Data yang diminta"`, hid `"Saldo berjalan"` when equal to `"Bisa dipakai"`, concrete number example (`pointsExampleHint`), inline `<p>` inside `AlertDescription` for stopped-count alerts. (P6) Warning alert in `ScheduleTab` when `"Berdasarkan jadwal"` has 0 windows. (P7) `point.view` and `point.edit` hints in `permissions.ts` note that customer-page points need `Lihat pelanggan`. (P8) `OffView` states honestly that picking `"Hari ini"` stops the previous count and leaves uncounted old orders uncounted (matching server deletion of `count_stopped`). Verified `-v2` screenshots on port 5197 including running count bar (`200 dari 450 order selesai`), stopped count notice, PO-item `OrderItemRefund` warning (1280 & 360 px), `Hak Akses` hints, and empty-window warning.
- 2026-12-31: Phase 16 step 16e part 1 done (`/akun/poin` and customer API; local commit pending push). `origin/usecase/shopkit` pushed at `168e97e9a7` (`shopkit_0043`–`0046` untouched). Added migration `shopkit_0047_store_points_indexes` (`shopkit_point_entries(customer_id, id DESC)` and `shopkit_redemptions(customer_id, id DESC)`), shared `rewardAvailability` & `parseRedeemPayload` in `points-contract.ts` (reused identically by `storeRewards` and `redeemReward`), `pointsSummary` for `/akun`, `routes/public/akun/poin.tsx` (404 off, `302 /akun/masuk?next=%2Fakun%2Fpoin` signed out, `private, no-store`, `noindex`, no `tags`), `routes/api/shopkit/points/{index,[code]}.ts`, `site/PointsPage.tsx` (registered in `site/main.tsx`), `/akun` link card, and `?code=` deep-link support in `admin/RedemptionList.tsx` (matched by `staff_redemption_new` email link). Optimized `storeRewards` from 1,128 → 628 → 170 rows read / 0 written (dropped `hasRequests` scan, dropped customer join, batched window names and order numbers, `LIMIT 21` pagination, no `users` join, addresses fetched only when `!isStaff` and an address reward exists). Measured row costs (200 entries, 100 orders, 50 requests, 20 rewards): `pointsSummary` off = 0/0, on = 7/0, `storeRewards` = 170/0, `redeemReward` = 120/12. Tests in `store-points.test.ts` (6 tests, including TC-52 raw privacy/staff masking/foreign 404/no-store/no tracking/explicit `?code=` email link, double-click idempotency + stale 409, 40-state parity). Browser verified in Chromium at 1280 and 360 px (light & dark, throwaway copy on port 5198 since 5197 was bound by `shopkit-16d-demo`), 0 console/page errors, 0 360 px overflows; after inspecting screenshots, changed customer history `order` label to `Pesanan`, fixed `Rincian per periode` row alignment at 360 px, and added `pr-12` to `RedeemDialog` header. 64/64 fuzz sweep and 5 shifted clocks (71/71 each) passed.
- 2026-12-31: Phase 16 step 16e part 1 review fixes (R1–R8). (R1) `parseRedeemPayload` requires `seenPoints` and `seenRequires`; `redeemReward` returns 409 before bank/address validation when either changed; `RedeemDialog` refreshes `usable`, `addresses`, and reward fields on 409/422/404 and switches to close-only `Tutup` when missing/hidden/out-of-stock/blocked by schedule or limit, with clearer insufficient-points wording. (R2) `DELETE /api/shopkit/points/[code]` passes optional `?seenVoidedPoints=`; `cancelRedemption` returns 409 with `voidedPoints` without changing rows when a period closed meanwhile; dialog re-confirms with the updated warning, or closes and refreshes when already approved/rejected. (R3) Added `safeNextPath` (`customer.ts`) mirroring starter `safeNext` plus URL origin check and blocking control chars; used in `AccountForms.tsx` (blocks `/\evil.example/x`). (R4) Exported `canCustomerEarnPoints` (`points.ts`); `pointsSummary` and `storeRewards` expose `canEarn` (`nextPointIn: null` when ineligible); `/akun` and `/akun/poin` tell non-earners clearly while keeping existing points usable; negative summary card reads `Menutup minus`. (R5) `#redeem-qty` can be cleared while typing; `> 1000` says `Jumlah maksimal 1.000 per penukaran.`; stock `> 0` below `qty` says `Stok tersisa N.`. (R6) History items include `period` and both `/akun/poin` and admin `CustomerDetail.tsx` prefix `Saldo` when multiple periods appear. (R7) Plain copy (`Diubah toko`, `Tertunda` note from `when`/`waitDays`, `berlaku paling lambat`, `limitYear` named in yearly limits, neutral `Dibatalkan` badge, Ubah Poin reason hint notes customer visibility). (R8) `?page=99`/`?rpage=99` offer `Kembali ke halaman 1`. Upgraded B4 parity test to 250 states across 2 periods, January overlap, and closing, asserting all 6 reasons occur. Row costs: `pointsSummary` off = 0/0, on = 9/0, `storeRewards` = 176/0, `redeemReward` = 120/12 (23/17 fresh). Round-2 Playwright check on port 5198 (0 errors, 0 360 px overflows): R1 price/requires/hidden 409s, R2 cancel 409, R3 redirect block, R4 non-earning 360 px, R5 qty/stock errors, uploaded reward image, history page 2 (>20 rows, neutral `Dibatalkan`), R8 `?page=99`, dark dialogs, 360 px confirm step.
- 2026-12-31: Phase 16 step 16e part 2 done (proof of Stage 1; ready for `0.3.0` release once user approves). `origin/usecase/shopkit` pushed at `6a81ebedd4` (`shopkit_0043`–`0047` untouched). Live upgrade from `shopkit/v0.2.0` (`7d02cbc37b`, throwaway copy port 5198, 14 order states, limited staff, PNG media, reseller, bundle, `free_product` discount; PO List item-refund not seeded in live HTTP script, covered by TC-32) had zero byte-for-byte diffs (`DIFFS []`) on reports, lists, CSV exports, and all 14 invoices, passed TC-30 while off, and matched independent raw SQL sums after enabling `"sejak 1 Januari"`. `stage1-proof.test.ts` verified `0.2.0` and full `0.3.0` backup restore with continuation (all 9 Paket B tables backed up; `mail_outbox` intentionally rowless), measured TC-65 row costs + `EXPLAIN QUERY PLAN` for 500 customers / 5,000 orders (`prodOff === prodOn` 6/0, `akunPoin` 83/0, `orderPaidToReady` 45/6, `count5000` 164,108/30,029, `close500` 46,652/2,001, `expiring` 26,518/3,010 with `dueBefore/After` 9), and checked exact text of all 5 emails. Two fixes made: `email-templates.ts` (`points_expiring` inclusive `"paling lambat"`, test-first red→green) and `admin/RedemptionList.tsx` (`Dibatalkan` badge neutral `secondary` + `text-muted-foreground` to match `PointsPage.tsx`, caught in TC-66 screenshot `berdu-1280-06-admin-redemptions.png`). TC-66 Playwright check (port 5198, 15 PNGs, 1280 & 360 px, 0 overflows, 1 expected 404 while off) completed; TC-62 permissions table added to `phases/F16-paket-b.md`; `SPEC.md` updated (Cost table, intentional texts, TC-30..42/52/62..66); `src/project/release-notes.md` (`## 0.3.0`, 1,796 chars) and `src/project/installer.json` prepared (not tagged/released).
- 2026-12-31: Phase 16 step 16e part 2 review fixes (A–F). (A) Complete fresh Partner Program TC-66 flow run on throwaway copy (port 5198, 19 PNGs `partner2-*.png`, 0 errors, 0 360 px overflows) across 7 shifted dates (`2026-05-15` to `2027-02-02`) covering `Agen` vs non-group `Siti`, 360 px `/akun/daftar` + physical `/checkout` + address redemption, pending→ready alarm, Window 1/2 limits, staff approve/done/reject, real `Poin Akan Hangus` email queued on `2027-01-02`, January 2 open periods, and Feb 2 closing (void `-4`, late order moved to `2027`, cancel-after-close void warning returning stock). (B) Fixed wording in `email-templates.ts` and `site/PointsPage.tsx` from `"berlaku paling lambat"` to `"berlaku sampai ... Tukarkan paling lambat tanggal itu"` (test-first red→green). (C) Measured real base store transfer lifecycle (`checkout→proof→confirm→ship→delivered`): **106 read / 55 written (off)** vs **163 read / 66 written (on, `when: 'arrived'`)** — delta **+57 read / +11 written** (1,000 orders/day: 55% written off, 66% on + 2% ready alarms); corrected `SPEC.md` Cost table. (D) Built `shopkit-0.3.0.zip` in throwaway scratchpad copy (`551 KiB` gzipped < 3 MB limit, 65 migrations) and verified `title`, `description`, and `notes` inside `release.json` (no tag, no publishing). (E) Rewrote `src/project/release-notes.md` `## 0.3.0` (`1,830/2,000` chars) in plain shop-owner Indonesian (benefit first, short single-idea lines, no jargon). (F) Audited `homeFigures` at 50,000 orders: `unshipped` uses `shopkit_orders_payment` and filters `shipping_status = 'unshipped'` row-by-row (~47.5k–50k rows/visit); smallest repair is partial index `shopkit_orders_unshipped ON shopkit_orders(payment_status) WHERE shipping_status = 'unshipped'` (report only, no change).
- 2026-12-31: Two pre-release repairs before `0.3.0` (pushed base `1c0fae0737`). (1) Added migration `shopkit_0048_orders_unshipped` (`CREATE INDEX shopkit_orders_unshipped ON shopkit_orders(payment_status) WHERE shipping_status = 'unshipped'`). At 5,000 orders (5 unshipped): `homeFigures` dropped `5,045 → 55` read (`TC-65` `homeOff`/`homeOn` `5,006 → 6`), `listOrders(?tab=unshipped)` dropped `10,007 → 27` read; lifecycle write delta `+3`/order (`58` off / `69` on, updated `SPEC.md` Cost table). 300-order random parity + `0.2.0`/`0.3.0` upgrade tests added. Audited `access`, `home`, `points` poll, and `listOrders` (`?page=1` 5,041 / `?tab=active` 20,006 reported to `t7`). (2) Unified expiring-points reminder in `expiringRedeemNote` (`points-contract.ts`, reusing `rewardAvailability`) for `/akun/poin` and `Poin Akan Hangus` email (`{{ redeem_note }}`, blank line stripped when empty, legacy default phrases safely rewritten in `notifications.ts` `send()`), plus `ScheduleTab` warning when a running yearly period has no window before `usableUntil`. Checked all cases in Chromium (`shots-16e-3/`, 12 PNGs, 1280 & 360 px, 0 errors, 0 overflows). Added Home lightness line to `src/project/release-notes.md` (`## 0.3.0`).
- 2026-12-31: `0.3.1` released (`5e1c7e5d39`, pushed & tagged `shopkit/v0.3.1`, CI/Release green, in installer). `shopkit_0049` and earlier may never be edited again.
- 2026-12-31: Phase 16 step 16f part 1 done (local commit `0f4174f7db`). Added migration `shopkit_0050_balance` (`shopkit_balance_entries` with `CHECK(after >= 0)`, `shopkit_customer_balances` with nullable `valid_until`, `shopkit_balance_totals`, `shopkit_balance_monthly` `WITHOUT ROWID`), `balance-contract.ts`, `balance.ts`, `ledger.ts` (`postBalance`, `balanceOf` — sole writer), `shopkit.balance` (hidden, default off), `balance_added` email (`defaultOff: true`), `balance.view`/`balance.edit`/`balance.manage` permissions (`balance.edit` → `customer.view` + `balance.view`), admin API/UI (`Apps > Saldo Pelanggan`, `CustomerBalanceCard` + `Ubah Saldo` dialog), `/akun/saldo` (`private, no-store`, session-only, read-only for staff), customer deletion refusal/cleanup, and `balance.test.ts` (TC-30, TC-43 ledger, TC-52, TC-62, TC-63, 2,500 random steps + backup restore + tamper detection, `0.3.1 → 0050` upgrade, 5k/50k benchmark). Full 2-shard suite: 155 files, 1,323 passed, 8 skipped, 0 failed.
- 2026-12-31: Added Bank Indonesia compliance hints (texts only, local commit `e75ce964de`) to `admin/PointsSettings.tsx` by `"Tidak hangus"` and in the reward form when `requires === 'bank'`. No behavior change.
- 2026-12-31: F1–F3 + `balance.view` repairs (local commit `264db4112b`): (F1) `ledger.ts` `postBalance` throws `'Balance has expired'` on any non-`'expire'` debit past `valid_until` before the alarm runs; (F2) stored `month TEXT NOT NULL` on `shopkit_balance_entries` (local `0050`), computed inside `postBalance` from `entry.at` + `shopkit.timezone`, read directly by `reconcileBalances`; (F3) `Ubah Saldo` dialog warns `"Alasan ini terlihat oleh pelanggan."`; opened `/admin/app/balance` read-only for `balance.view` (controls gated by `balance.manage`).
- 2027-01-01: Test-only new-year date fixes (local commit `b5558472ee`): `bugbash-030.test.ts` (`#3`, `#6`, `#9`) and `stage1-proof.test.ts:466` switched from UTC `toISOString().slice(0, 10)` to `dayIn(..., tz)`; `points-admin.test.ts` N1 case 2 sets explicit `shopkit.pointsFrom = '2026-01-01'`. All 3 files verified passing on `2027-01-01 01:11 WIB` (app code unaffected).
- 2027-01-01: Phase 16 step 16g done (paying with balance; local commit pending push). Migration benchmark in real workerd DO SQLite with all indexes & triggers: recreating `payment_method` wrote **10,378 rows (5k)** / **100,378 rows (50k — exceeds 100k/day Free Plan limit!)**; `ADD COLUMN` only (`shopkit_0052_order_balance`: `balance_used`, `balance_state`, `balance_full`, `checkout_key` + 2 empty partial indexes) wrote **2–4 rows at both 5k and 50k**. Added `dueOf`/`ORDER_DUE_SQL` and `effectivePaymentMethod`/`ORDER_METHOD_SQL` (`payment.ts`, tested equal in TS & SQL), `shopkit.balancePartial` (default on, switch in `Apps > Saldo Pelanggan`), single idempotent doors `holdOrderBalance`/`returnOrderBalance`/`reclaimOrderBalance` (`balance.ts`, keyed strictly by `orders.balance_state`), checkout balance tick + `Saldo` method + `seenBalance` + `checkoutKey` (`orders.ts`, `CheckoutPage.tsx`, `preview.ts`), invoice `Sisa bayar` (`invoice/[number].tsx`), Duitku `dueOf` & late reclaim (`online.ts`), staff late `Tandai Terbayar` + COD `return_received` + `listOrders`/`reports` `ORDER_METHOD_SQL` (`order-admin.ts`, `reports.ts`, `OrderPayment.tsx`, `OrderDetail.tsx`, `templates.ts`, `print.tsx`), `deleteCustomer` refusal while holding balance order, and temporary 16i 409 guards on `refund`/`refund_item`/`total`/`method`/`editOrder`. Checkout costs (`order-balance.test.ts`): off `72/24`, on unused `75/22`, on used `92/31`; full lifecycle off unchanged (`111/67` points off, `168/78` points on). Full 2-shard suite on `2027-01-01`: 157 files passed (only the 3 `bugbash-030` + 1 `points-admin` date bugs fixed in `b5558472ee` and 1 `order-list.test.ts` ref query updated for new columns, all re-run green).
- 2027-01-01: Phase 16 step 16g review fixes G1–G3 (local commit on top of `8a7fd57176`). (G1) Added `refundableTotalOf(total, balanceUsed, balanceState)` in `payment.ts` (returns `dueOf(total, balanceUsed)` while `balanceState === 'returned'`) and used it as the single rule in `order-admin.ts` (`resolveOrderRefund`, `refundPreview` for whole order, PO item, and `netOf`, `paymentAction` `'refund_item'`), `settle.ts` (`netOf`), `admin/OrderPayment.tsx` (`refund` dialog max & hint), and `admin/OrderItemRefund.tsx` (`suggested` cap & hint). Tested all four late-Duitku ways in (cancelled, rejected, expired+spent, expired PO without room) plus PO `refund_item` cap, verifying `refund` (`total`, `minus_shipping`, `custom`), `refundPreview`, `shopkit_turnover.net`, and points. (G2) `orders.ts` `createOrder` now matches `markPaid` on `shopkit.reduceStockOn`: full-balance orders leave `stock_status = 'not_reduced'` when `reduceStockOn === 'shipment'` and take stock once on shipment (tested all 4 values against transfer `markPaid`). (G3) `orders.ts` `createOrder` now also queues `staff_new_order` on full-balance orders (buyer still receives only `order_paid` without payment request; staff mail shows `Pembayaran: Saldo`). All three tests added red-first in `order-balance.test.ts` (11/11 green). Checks: `bun run check`, `bun run init-project --check`, full 2-shard suite **157 files, 1,344 passed, 8 skipped, 0 failed** (shard 1: 79 files / 663 passed / 7 skipped; shard 2: 78 files / 681 passed / 1 skipped).
- 2027-01-01: Phase 16 step 16h done (Sisa bayar on every screen; local commits `546e0ec656`, `d58563cdc2`, not pushed). Added `isBalanceClosed` (`payment.ts`), `balance_returned`/`balance_reclaimed` (`ORDER_EVENT_LABELS` in `order.ts`, verified by source-scan test), `balance_used`/`amount_due` in `ORDER_VARIABLES` (`email-templates.ts`) & `orderVariables` (`templates.ts`), and `renderOrderTemplate` keeping `{{ order_price }}` as full total while rewriting payment-prompt defaults and appending `Saldo dipakai`/`Sisa bayar` (or `Saldo dikembalikan` when closed) on templates without `{{ amount_due }}` (decision table in `phases/F16-paket-b.md`; balance off byte-for-byte identical to `0.3.1`). Updated `OrderDetail.tsx` (`PaymentBox`, totals box, report mismatch), `OrderList.tsx` (compact note under full total), `print.tsx` (Invoice, Thermal, COD `Slip`), `invoice/[number].tsx` (`isBalanceClosed` hides `Sisa bayar`), `balance-contract.ts`/`balance.ts`/`BalancePage.tsx` (link `#orderNumber` to invoice, drop duplicate auto-generated reason), `report.ts`/`reports.ts`/`SalesReport.tsx`/`Home.tsx` (`balanceUsed` in same SQL query, 0 extra rows read; `balance: 'Saldo'` in `REPORT_METHOD_LABELS`), `exports.ts` (append `Saldo Dipakai` & `Sisa Bayar` only when balance on or used; 27 exact `0.3.1` columns otherwise; `effectivePaymentMethod`), `"Ijinkan"` -> `"Izinkan"` (`settings.ts`, `BalanceSettings.tsx`), and footer year in shop time zone (`site/Document.tsx`). Added `order-balance-screens.test.ts` (6/6: 5a–5e, TC-44 across 4 payment modes incl. live Duitku `paymentAmount` and shop-edited templates, TC-50 30-order random parity) and `templates.test.ts` balance checks. Measured costs (`order-balance-screens.test.ts`, 34 orders): `salesReport` `283 read`, `homeFigures` `236 read`, `listOrders` `88 read`; `balance.test.ts` (5k customers) unchanged (`46`/`36`/`15`/`16/14`/`60,003`). Checks: `bun run check`, `bun run init-project --check`, full 2-shard suite **158 files, 1,351 passed, 8 skipped, 0 failed** (shard 1: 79 files / 668 passed / 7 skipped; shard 2: 79 files / 683 passed / 1 skipped).
- 2027-01-01: Phase 16 step 16i done (changes and refunds of mixed orders; local commits `a5c32a5ef8`, `f2d326b978`, not pushed; 16j not started). Money rules written first in `phases/F16-paket-b.md`, then red-first tests (`mixed-orders.test.ts`, 6/6 failed red first). Added migration `shopkit_0053_mixed_refunds` (`ADD COLUMN` only: `refund_balance`, `refund_money` on `shopkit_orders` and `shopkit_order_items`; zero table rebuild; added to `upgrade.test.ts`), pure `splitRefund` & `isCodReturned` (updating `isBalanceClosed`, `isAwaitingPayment`, `amountToPayOf` to take `shippingStatus`) in `payment.ts`, `returnBalanceRefund`/`reclaimBalanceRefund` & fixed `balanceDeleteBlockReason` (allows deleting customers whose held-balance orders are paid/finished; blocks only waiting or `refund_requested`) in `balance.ts`. Removed all 16g temporary 409 guards in `order-admin.ts` and `admin/OrderPayment.tsx`: `refund` (all 3 modes) & `refund_item` split balance first (even while off), store exact split, log both amounts, email both amounts (`templates.ts`), show both amounts in `invoice/[number].tsx`/`OrderDetail.tsx`/`OrderItemRefund.tsx`/export (`Refund Saldo`, `Refund Uang` appended when balance on or used), and show exact transfer amount + `"Akun pelanggan sudah dihapus."` before clicking; atomic `cancel_refund`/`cancel_refund_item` re-take balance once or refuse with SPEC text when spent/expired/deleted. `Ubah Metode`, `Ubah Total`, `Edit Order`, and `shipping_cost` keep held balance, enforce `total > balance_used` (SPEC text) and `ONLINE_MIN` on Sisa bayar, and recompute kode unik on Sisa bayar; full-balance orders remain protected by status checks. Returned COD hides `Sisa bayar`/`Tagih COD`/`Siapkan Rp` everywhere. Added `mixed-orders.test.ts` (TC-48, TC-49 incl. concurrency & off-mode return, customer delete + all-money refund, returned COD, omzet/points parity vs all-cash, 3,000-step random simulation).
- 2027-01-01: Phase 16 step 16i review fixes J1–J4 (local commit `606fe2d16f`, accepted by `t7`, not pushed). (J1) `reject_refund` and `cancel_refund` in `order-admin.ts` now reclaim a returned balance via `reclaimOrderBalance` whenever `balance_state === 'returned'`, or refuse with 409 and change nothing (`"Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi. Refund uang yang diterima."` / `"... Refund tidak bisa dibatalkan."`); updated G1 test in `order-balance.test.ts` (`expired+spent` reclaims Budi's 20k from `oPoNoRoom` -> `t.net = 50_000`; `expired PO no room` then refuses at balance 0). (J2) `refundPreview` now returns `toBalance`, `toMoney`, and `customerDeleted` from `splitRefund` (kept even without `point.view`, while `currentBalance`/`nextBalance` stay hidden); extracted `useRefundPreview` + `RefundSplitNote` in `RefundPointsWarning.tsx` and switched all three refund dialogs (`OrderPayment.tsx` for list & detail, `OrderItemRefund.tsx`) to consume the single server response (no client-side `splitRefund`; updated `points-ui.test.ts` typed literals). (J3) Removed `expirePendingOnline` so pending Duitku links keep `status = 'pending'` and `check_at` intact as the lost-callback safety net; `online.ts` `prepare()` now skips any link with `created_at <= max(event.at)` for `('total', 'method', 'edited')`, and `applyTransaction` normalizes `payment_method = 'online', unique_code = 0, total = fullNoCode` when a late Duitku payment matching `expectedDue` lands on `cancelled`/`rejected`/`expired && !poHasRoom`/`!reclaim.ok` (found by the 3,000-step random test). (J4) Scoped `ONLINE_MIN` refusals on `method`, `total`, and `shipping_cost` to `balance_used > 0` to keep `0.3.1` behavior for orders without balance. Expanded `mixed-orders.test.ts` with J1–J4 tests (seen red first) and upgraded the 3,000-step simulation to check independent cash & ledger books per means at every step, including `reject_refund`, PO `refund_item`/`cancel_refund_item`, and `deleteCustomer`. Checks: `bun run check`, `bun run init-project --check`, full 2-shard suite **159 files, 1,364 passed, 8 skipped, 0 failed** (shard 1: 80 files / 673 passed / 7 skipped; shard 2: 79 files / 691 passed / 1 skipped).
- 2027-01-01: Phase 16 step 16j part 1 done (points into balance, local commit `dcd5524b5e`, not pushed). Rules written first in `phases/F16-paket-b.md`, then red-first tests (`points-convert.test.ts`, 6/6 failed red first). Added 3 hidden settings (`shopkit.pointsUse` default `'rewards'`, `shopkit.pointsValue` default `1_000`, `shopkit.pointsAutoBalance` default `false`), migration `shopkit_0054_point_convert` (`ADD COLUMN balance_entry_id INTEGER` without rebuilding `shopkit_point_entries` or adding a forward FK to `0050`, plus `shopkit_point_conversions`), `maybeAutoConvertPoints` inside `ledger.ts` `post()` (single door for positive `'order'`/`'staff'`/`'redeem_return'` entries; covers minuses first incl. unclosed past-closing minuses; caps at `min(delta, usableTotal, periodAfter)` so pre-existing points stay; skips `'carry'`, closed periods, off settings, deleted/non-login customers), manual `convertPoints` + `POST /api/shopkit/points/convert` (TC-52 own-session check, `10/15m` rate limit, idempotency, stale `seen`/`seenPointValue` 409, soonest-ending period first, `postBalance` extending `valid_until`), `refundPreview.balanceUntouched` (`"Saldo pelanggan tidak dikurangi."` on `pointsMinus > 0`), `Diubah jadi saldo` label in `CustomerDetail`, `PointsPage`, and `exportPointsPage`, `AdminLink` for `/admin/app/balance` in `PointsSettings`, and `Saldo`-only wording across `/admin/app/points`, `/admin/customer/redemption` (`pointsOpen`/`home`/`export`), `listEmailTemplates` (4 redemption templates hidden), `points_expiring` (`"Ubah menjadi saldo paling lambat <date>."`), `/akun`, and `/akun/poin`. Updated `stage1-proof.test.ts` and `upgrade.test.ts` for `0054`. Measured costs (`points-convert.test.ts`): migration `ADD COLUMN` = **241 read / 1 written** at both 5k and 50k entries; `countStep` (50 orders) = **2,523 read / 304 written (`6.08`/order)** off vs **4,124 read / 954 written (`19.08`/order)** on -> lowered `COUNT_DAILY_LIMIT_AUTO` to **`3,000/day`** (~57k written/day) and `COUNT_EST_ROWS_PER_ORDER_AUTO = 19`. Checks: `bun run check`, `bun run init-project --check`, full 2-shard suite **160 files, 1,373 passed, 8 skipped, 0 failed** (shard 1: 80 files / 680 passed / 7 skipped; shard 2: 80 files / 693 passed / 1 skipped).
- 2027-01-01: Phase 16 step 16j review repairs K1–K5 (local commit `c7bd94d208`, not pushed). (K1) `savePointSettings` returns `409` with `autoConvertWarning` (read only when needed) when turning on `Langsung jadi saldo` or accelerating waiting points while it is/becomes on; `RulesForm` opens `ConfirmDialog` and resends `confirmAutoConvert: true`. (K2) `count`, `ready`, and `rate` jobs share `auto_budget` (`3,000/day`) in auto mode (`pointsDue` ignores `auto_budget` and respects `next_at`); ordinary `dueReady` remains uncapped. (K3) Points history prints `"Sisa <n> poin"` and `"Diubah jadi saldo Rp<x>"` once; `AdjustPointsDialog` uses `"poin"` throughout; `/akun/saldo` normalizes `point_convert` reasons to `"Dari <n> poin"`. (K4) `AdjustPointsDialog` previews auto-converted points/rupiah before saving and reports them in the toast. (K5) `PointsSettings` warns when `when === 'paid' && use !== 'rewards'` that a later refund takes back points, not balance. Upgraded 3,000-step random simulation in `points-convert.test.ts` to exact independent books (`dbPtsSum`, `balConvertSum === expectedConvertedRp`, `convertedPts <= peakEarnedPts`). Full 2-shard suite: **160 files, 1,376 passed, 8 skipped, 0 failed** (shard 1: 80/683/7; shard 2: 80/693/1).
- 2027-01-01: Phase 16 step 16j part 2 done (Stage 2 proof, commit `1c734dc173`). Added `stage2-proof.test.ts` (TC-62 full HTTP permission matrix, TC-52 balance/convert privacy, TC-64 `0.3.1` dump upgrade + full Stage 2 backup/restore with continuation and `reconcileBalances`, TC-65 row costs vs `0.3.1` baseline + 500-customer expiry alarm). Live upgrade from `shopkit/v0.3.1` tag on throwaway port `5198` applied `shopkit_0048`–`0054` cleanly with byte-for-byte equal `export-031.csv`, unchanged totals/statuses/reports/points/redemptions (`home.today` only gained `balanceUsed: 0`), `balanceEnabled: false`, `/akun/saldo` `404`, and `reconcileBalances` ok. TC-66 verified in Chromium (`agent-browser`, 1280 & 360 px, 0 console errors, 0 overflows) for both Default way and Berdu's way. Noted minor cosmetic duplicate reason line in `CustomerBalanceCard.tsx` (`Pembayaran pesanan #...`). Prepared `## 0.4.0` in `src/project/release-notes.md`. Tables in `phases/F16-paket-b.md`.
- 2027-01-01: `0.4.0` released (`771b6b0c31`, pushed & tagged `shopkit/v0.4.0`, CI & Release green, complete in the installer). `771b6b0c31` added Saldo Pelanggan to `src/project/installer.json` and raised timeouts on 5 slow tests (no product code changed). Migrations up to `shopkit_0054_point_convert` are now released and may never be edited. Nothing is waiting to be pushed for Stage 2; next is trying `0.4.0` on one real shop (real mailbox, real Duitku mixed order, real iPhone), then Stage 3 (affiliates, `16k`–`16n`, not approved to start yet).
- 2027-01-01: Phase 16 step 16k done (Stage 3 affiliates: program and members, commit `acd3dda465`; no 16l order attribution or 16m commissions yet). Design in `phases/F17-afiliasi.md`; migration `shopkit_0055_affiliates`; 13 hidden non-public settings; `affiliate-contract.ts`, `affiliates.ts`, `affiliate.*` permissions, 3 hidden-when-off emails, `Apps > Afiliasi`, `Pelanggan > Afiliasi` (`Anggota` + `Program` tabs), `/daftar-afiliasi`, `/akun/afiliasi` compact form, `/halaman/daftar-afiliasi` untouched, TC-30 exact **112/67** lifecycle, Chromium 1280 & 360 px (`shots-16k/`).
- 2027-01-01: Phase 16 step 16k review fixes M1–M8 (`e78ef74672`; 16l not started then). (M1) `POST /api/shopkit/affiliate/join` requires `termsVersion` and returns `409` `"Syarat baru saja diperbarui. Baca dulu yang baru."` with `latestTerms`+`latestHtml` on mismatch; `AffiliateSignup.tsx` shows new terms live, unchecks `agreed`, and keeps bank fields. (M2) Split `affiliateConfig` (no `count(*)`) from `affiliateSettings`, added lightweight `affiliateSummary` for `/akun`, dropped `upper()` in `isCodeTaken` to hit the unique index (`1,000` members: `guestSignupRead=16`, `akunSummaryRead=3`, `customerViewRead=19`, `codeChangeRead=3`, `adminSettingsRead=1,016`). (M3) `saveAffiliateSettings` refuses `payoutMode` `'balance'`/`'both'` only when changed while `shopkit.balance` is off; both admin and customer screens state payout to Saldo is paused. (M4) `stop` allowed only from `active`/`pending_terms`; `restart` returns previous state; `addAffiliateByStaff` reactivates `rejected` rows. (M5) `/akun/afiliasi`, `/akun` card, and all 3 customer APIs return `404`/hide while program is off (staff list stays). (M6) `anonymizeCustomerAffiliate` erases `reason`. (M7) Added Duitku return, Google sign-in, and extra params to `RESERVED_QUERY_CODES` (case-insensitive). (M8) Inline field errors for `reason`/`code` in `AffiliateDetailDialog`, removed `"(Markdown)"` jargon; noted starter `NavItem` supports one `path` prefix only (breadcrumb stays `Admin > Home`). Noted for `16n`: `Jadikan Afiliasi` from the customer's own admin page.
- 2027-01-01: Phase 16 step 16l done ("Whose order", `0535b08507`; no 16m commission ledger or payouts yet). Added migration `shopkit_0056_order_affiliates` (`shopkit_discounts.affiliate` + `shopkit_order_affiliates`, no column on `shopkit_orders`, no row for non-affiliate orders/clicks/drafts/PO List), `COUPON_INPUT_MAX = 51` across `checkout-link.ts`, `preview.ts`, `order.ts`, and `CheckoutPage.tsx`, `normalizePhoneId`/`parseAffiliateClicks`/`affiliateHeadScript`, synchronous `<head>` inline script in `Document.tsx` (omitted when off -> identical to `0.4.0`; `shopkitSaveAffiliateSettings` clears storefront cache), consent handling in `tracking.ts`, query-preserving 301 on `/product/[slug]`, exact-first + last-separator coupon split (`discounts.ts`/`discount-admin.ts`), `resolveOrderAffiliate`/`recordOrderAffiliate`/`getOrderAffiliateView`, `orderFor` stripping `affiliate` without `affiliate.view`, `Afiliasi` tick in `DiscountForm.tsx`, and `Afiliasi` block in `OrderDetail.tsx`. Measured lifecycle (`AFF_16L_COSTS`): off **112/67**, on without code **112/67**, on with link **118/69**, on with coupon **124/71**.
- 2027-01-01: Phase 16 step 16l review fixes N1–N2 (`663d14f032`; accepted). (N1) `affiliateHeadScript` always writes this visit's code to `sessionStorage` and to `localStorage` unless refused; `parseAffiliateClicks` and `mergeAffiliateClicks` deduplicate per code keeping latest time and return the last 3 **by time**. (N2) PO List preview and checkout refuse affiliate coupons with `"Kupon afiliasi tidak berlaku untuk PO List."` while on (unknown while off) without counting a use, and skip link attribution. Accepted in `SPEC.md` and `HANDOFF.md`: 3 same-origin preloaded static assets carry the initial `Referer` to the store's own server only.
- 2027-01-01: Phase 16 step 16m Part 1 repairs O1–O5 (`2df60c2906`). O1: `commissionDue` now returns `job.next_at` alone while a paced job waits for its next slot (prevents hot alarm loop with >200 due commissions). O2: `affiliateDeleteBlockReason` refuses only while `waiting_payment`/`pending` exist or `total_balance !== 0` (allows deleting after settling `ready` to Rp0 via `Ubah Komisi`, with actionable copy). O3: added `shopkit_commissions_aff_order ON shopkit_commissions(affiliate_id, order_id DESC)` inside unreleased `0057`; query plan uses covering index (`aff1Read: 473` down from `2,259`, `aff2Read: 92`). O4: `Program` tab shows `Masa tunggu` and `Anggap sampai setelah` values with `AdminLink` to `/admin/app/points`. O5: `TC-31` refactored to use real `createOrder`, `paymentAction`, `shippingAction`, `refuseCommission`, `adjustCommission`, and `runCommissionAlarm`. Full suite **164 files, 1,404 passed, 8 skipped, 0 failed**.
- 2027-01-01: Phase 16 step 16m Part 2 repairs P1–P6 (`b76294c77c`). P1: payout batch requires `seenMethod` and (for bank) `seenBankName`/`seenBankNumber`/`seenBankOwner`, refusing changes with 409 `"Cara pencairan atau rekeningnya baru saja berubah. Muat ulang halaman."`. P2: Home reminder counts eligible affiliates payable now (same rule as tab `Pencairan`, cached per `WeakMap<SqlStorage>` + store day, invalidated synchronously on commission/payout/affiliate/balance/general writes; copy `"N afiliator menunggu dicairkan"`; `SPEC.md` updated). P3: bank payout cancel refused after customer deletion. P4: reusing an idempotency key after cancellation returns 409. P5: `anonymizeCustomerAffiliate` erases payout `note`/`cancel_reason` and ledger `payout`/`payout_cancel` reasons keeping amounts intact. P6: `PayoutList.tsx` always reloads after batch submit, uses server `today` in store timezone, and formats dates like `31 Des 2026`.
- 2027-01-01: Phase 16 step 16n Part 1 done locally (not pushed; stopping for review before Part 2 exports/emails/full proof). Upgraded `/akun/afiliasi` (`AffiliatePage.tsx`, `affiliates.ts`, `affiliate-contract.ts`, `routes/api/shopkit/affiliate/{commissions,adjustments,payouts}.ts`): `buildAffiliateLink` (own-shop addresses only, replaces existing `queryCode`, keeps other params & `#hash`, refuses other hosts/schemes/protocol-relative), coupons with separator, product picker, balance summary, `Komisi`/`Penyesuaian`/`Pencairan` tabs using `LIMIT 21` (`hasMore`, O(page) reads: `viewRead: 11`, `commRead: 25`, `payRead: 24`, `adjRead: 3` at 500 commissions / 100 payouts), tax split only when `taxAmount > 0`, masked bank, plain-word rules, `waiting`/`pending_terms`/`rejected`/`stopped` states, inline error states, strictly ZERO buyer/order/product/internal-note PII in JSON or HTML, and `CustomerAffiliateCard.tsx` (`Jadikan Afiliasi`) on admin customer detail (`GET /api/admin/shopkit/customers/:code/affiliate`). Shortened mobile tab labels (`Tautan`, `Komisi`, `Pencairan`, `Syarat`) to fit 360 px cleanly.
- 2027-01-01: Phase 16 step 16n Part 1 review fixes Q1–Q6 (`e2406ce42e`). `parseAffiliatePage` clamps `[1, 100_000]` across all 8 storefront and admin affiliate paging routes; `agree.ts` returns refreshed `view` with `products`/`coupons`; empty bank warning with link to `Syarat` tab; rules always mention PO List orders and own purchase + reseller sentence; `buildAffiliateLink` accepts own-shop host without scheme; `useRef(false)` double-click guards across all 7 Stage 3 forms/cards. Full 2-shard suite: **166 files, 1,414 passed, 8 skipped, 0 failed** (shard 1: 83/707/7; shard 2: 83/707/1).
- 2027-01-01: Phase 16 step 16n Part 2 done locally (Stage 3 complete; no version bump, no push/tag/release). Added keyset-paged formula-safe exports `Transaksi Afiliasi` (`affiliate_transactions`, incl. `Penyesuaian`) and `Pencairan Afiliasi` (`affiliate_payouts`, incl. `Komisi`/`Potongan Pajak`/`Ditransfer`, bank masked unless `affiliate.payout`) with `<ExportMenu>` buttons in `CommissionList.tsx` and `PayoutList.tsx`; added `affiliate_paid` (`Komisi Dicairkan`) email template and queued it once per succeeded payout in `createPayoutBatch` (`Batalkan Pencairan` sends no email; noted in `SPEC.md` and `F17-afiliasi.md`); added `stage3-proof.test.ts` (upgrade `0.4.0 -> 0055–0058`, all 11 tables in backup/restore, off parity, exports, email variants, `TC-63` deletion hygiene, `TC-62` 17-admin/3-storefront matrix); added Stage 3 Free Plan cost table (1,000 orders/day with 300 by affiliates = `131,800 read` `2.6%` / `77,500 written` `77.5%`, 10,000 visits/day ≤ `60,000 read` `1.2%` / `0 written`) and updated `TC-53`..`TC-68` test references in `SPEC.md`; added `## 0.5.0` draft notes in `src/project/release-notes.md` (no version bump in `package.json`/`installer.json`).
- 2027-01-01: Stage 3 review repairs R1–R2 + `0.5.0` release prep (local commit, no push/tag/release). (R1) `affiliate-payouts/index.ts` now calls `mailDeliverSoon(c)` when at least one payout succeeds so `affiliate_paid` attempts delivery immediately and schedules retry alarms; audited every other Stage 3 mail queue (`join.ts` -> `staff_affiliate_application`, `affiliates/[id].ts` -> `affiliate_approved`/`affiliate_rejected`, both already call `mailDeliverSoon`). (R2) `export/affiliate_payouts` now requires `affiliate.payout` (plus `data.export`) instead of `affiliate.view`, removing bank masking there. Updated `SPEC.md`, `F17-afiliasi.md`, `src/project/release-notes.md`, `src/project/installer.json` (added Program Afiliasi to description; version itself comes solely from tag `shopkit/v0.5.0` / `RELEASE_VERSION` per `build-info.ts`), and `HANDOFF.md`.
