# Kioslink: build plan

Status: Phases 0 to 9 done; released as `kioslink/v0.1.0` (2026-12-17). Requirements: [`SPEC.md`](SPEC.md). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Work on `usecase/kioslink` in its worktree; take starter changes with `bun run sync-main`.
- One plugin, `src/features/kios/`: migrations `kios_000N_*`, `Db` methods `kios*`, the `alarm` hook, `serverApi` for `/api/webhook/duitku`. Topic files (`blocks.ts`, `products.ts`, `orders.ts`, `online.ts`, `vouchers.ts`, `buyers.ts`, `stats.ts`, pure rules apart).
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`; network calls go in `steps(...)`.
- Each step ends with `bun run check`, `bun run test`, and, for a screen, a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- Reuse first: the named source is read and copied with its tests before writing new code. `shopkit`, `event`, `pintaslink` below mean `origin/usecase/<name>`, `src/features/<name>/`.
- A step that needs a starter change (a filter, a slot) is marked "needs main first". None is known yet.
- Free Plan: a storefront visit reads cached data and writes at most one stats row.

## Phases

### 0. Project setup

- [x] Branch `usecase/kioslink` and worktree created from `main`; names set by `bun run init-project kioslink`.
- [x] SPEC approved by the user, open questions answered.
- [x] `src/project/config.ts`: disable `home` and `notes` (as shopkit; no `areas` setting, since only admins sign in). The `/app` redirect to `/admin` is served by the kios plugin in phase 1.
- [x] `FILES` R2 binding in `wrangler.jsonc` and `src/project/env.d.ts` (shopkit). R2 must be enabled on the Cloudflare account before deploy.
- [x] Prototypes in `prototypes/` reviewed and accepted by the user without changes (2026-12-16).

Exit: SPEC approved; `check` and `test` pass with the plugins disabled.

### 1. Pages, blocks, storefront (SPEC 4, 5)

- [x] Plugin skeleton (serves `/`, `/app` sends admins to `/admin`, `/admin` Beranda; login lands admins on `/admin` through `auth.homeAfterLogin`), migration `kios_0001_pages` (profile, pages with the home page, blocks).
- [x] Rules for the five basic blocks (`blocks.ts`, messages in `contract.ts`), HTML sanitiser (`sanitize.ts`, copied from donations). TC-03 and TC-04 at rule level; the save route repeats them through `call()`.
- [x] Image upload to R2: `POST /api/admin/kios/media`, served at `/media/:key` (shopkit `media.ts`, `image.ts`, and their tests; GIF added and sent uncompressed). Removing unused images comes with the block save.
- [x] `/admin/halaman`: page tabs (add, rename, hide, delete), add block, edit forms, block menu (show/hide, highlight, wiggle, copy link, duplicate, move to page, delete), drag and arrows to reorder, phone preview. Statistik and the product entries of the menu come with phases 3 and 8.
- [x] Storefront `/`, `/h/:slug` (own document and `site/store.css`), cached in the Durable Object (`cache.ts`, cleared by `afterWrite`) and for 30 s in the Worker isolate (`public-cache.ts`, cleared by admin writes), `Cache-Control: public, max-age=60`. The product search box shows once a page has product blocks (phase 3).

Exit: the creator builds a link page and visitors see it. Tests: TC-01, TC-02, TC-03, TC-04, TC-20.

### 2. Appearance (SPEC 6)

- [x] Theme data and contract (`theme.ts`, `profile.ts`): five own presets, background flat, gradient up or down, or image; four button styles, three shapes; three self-hosted fonts in `site/fonts/` (bundled by Vite with `store.css`, not in `public/`); eight social networks with Lucide symbols (no brand logos).
- [x] `/admin/tampilan` (profile, social links, theme) with a live preview: the editor sets the theme's CSS variables in the preview's document before saving. The theme sits on `<html>` of every storefront page, the 404 page included. TC-23.

Exit: the creator changes the look and sees it live. Tests: TC-23.

### 3. Digital products (SPEC 7)

- [x] Migration `kios_0002_products`, product rules (`product.ts`), files and links (shopkit's `storeDigitalFile`, private `d-` keys, 25 MB; the size is read from R2).
- [x] Product block: form in SPEC order at `/admin/halaman/produk/...`, save dialog with both links, duplicate (a new product and code), soft delete (also when its page is deleted), "Salin link checkout".
- [x] `/p/:code` product page, layouts (two grid products share a row), sold out state, product search. The buy button reads "Toko belum menerima pesanan." until checkout (phase 4).

Exit: a product is visible with price and description. Tests: TC-05, TC-06, TC-07.

### 4. Checkout, orders, transfer (SPEC 8, 9 transfer, 10)

- [x] Migration `kios_0003_orders`; checkout write: totals, stock, unique code, free order (shopkit `order.ts`, `orders.ts`, `payment.ts`); rate limits with `reserveAttemptKeys`.
- [x] `/p/:code/checkout` and `/pesanan/:number`; "Sudah Transfer".
- [x] Payment settings and bank accounts (shopkit `payments.ts`); setup gate when email is off.
- [x] Emails through `enqueueMail`; alarm for expiry and mail retries (shopkit `expiry.ts`).
- [x] `/admin/pesanan`: tabs, filters, detail, confirm, reject, cancel, resend, CSV.

Exit: a product is sold by bank transfer end to end. Tests: TC-08, TC-09, TC-11, TC-12, TC-15, TC-16, TC-24, TC-25.

### 5. Duitku (SPEC 9)

- [x] Secret settings, `duitku.ts`, `online.ts`, `/api/webhook/duitku`, checks in the alarm (copy shopkit with its tests).
- [x] One real sandbox payment with the creator's merchant code: done by the user on 2026-12-17 through a Cloudflare quick tunnel to the dev server (not a deployed Worker); order KL-261217-0004 became Lunas by itself.

Exit: a sandbox payment marks the order paid by itself. Tests: TC-13, TC-14.

### 6. Area Pembeli (SPEC 11)

- [x] Migration `kios_0005_buyers` (codes, sessions, `rowlessTables`), code request and check, session cookie (shopkit customer sessions; `sessionHash`).
- [x] `/member`: Pembelian Saya, file download through the Worker.

Exit: a buyer signs in with a code and downloads. Tests: TC-17, TC-18, TC-19.

### 7. Vouchers (SPEC 12)

- [x] Migration `kios_0006_vouchers` (0005 was taken by buyers), pure evaluation (`voucher.ts`, after shopkit `discounts.ts`), quota released on expiry.
- [x] `/admin/voucher`, voucher box at checkout, shown vouchers on the product page.

Exit: a voucher lowers a total and runs out. Tests: TC-10.

### 8. Beranda and statistics (SPEC 13)

- [x] Migration `kios_0007_stats`, beacon, days by time zone (pintaslink `zoneOf`, day helpers).
- [x] Beranda with setup checklist; `/admin/statistik`; block menu "Statistik".

Exit: the creator sees views, clicks, and sales. Tests: TC-21.

### 9. End to end

- [x] Full browser pass of TC-22; empty states and errors; `README.md` of the project; `src/project/installer.json` (title, Indonesian description).

Exit: TC-22 passes at both widths. Tests: TC-22.

### Last. Release

- [x] Tag `kioslink/v<version>` only when the user asks (`websiap-release`). Never deploy without an explicit request.

## Later

Events and check-in (event), video courses (lms), supports (donations), blog (blog), appointments (sapabot's Cal.com), affiliate links, email collection, physical products (shopkit), cart, add-ons, flash sale, reviews, landing page builder, pixel and GA4, public API and webhooks, product import through lynk.id's Open API, staff accounts.

## Progress log

- 2026-12-16: research of the reference product; branch, names, SPEC draft, and plan (user chose the name, one installation per creator, and version 1 scope).
- 2026-12-16: SPEC approved with decisions 8 to 13; Indonesian admin labels (user).
- 2026-12-16: clickable prototypes of the version 1 screens (user asked for them before the build).
- 2026-12-16: prototypes accepted without changes; `home` and `notes` disabled, `FILES` R2 binding added. Phase 0 done.
- 2026-12-16: kios plugin skeleton and `kios_0001_pages`. `/app` sends admins on with a full page load: a router `<Navigate>` to `/admin` ends on the `/app` SPA's 404 (shopkit's `AppHome` has the same bug).
- 2026-12-16: block rules and the text sanitiser. The sanitiser keeps tables, `span`/`div`, and an allowlist of inline style properties and values, and drops every iframe (donations kept YouTube and Vimeo players). TikTok short links (`vm.tiktok.com`) are refused: their video id needs a network call.
- 2026-12-16: image upload to R2.
- 2026-12-16: `/admin/halaman` and the storefront; browser-checked with ego-browser at desktop width and 360 px. Phase 1 done. The show window uses the browser's time zone until the store's time zone setting exists. Tests that write SQL directly clear both storefront caches.
- 2026-12-16: Tampilan. Phase 2 done; browser-checked with ego-browser at desktop width and 360 px.
- 2026-12-17: Digital products. Phase 3 done; browser-checked with ego-browser at desktop width and 360 px.
- 2026-12-17: Checkout, orders, transfer. Phase 4 done; browser-checked with ego-browser at desktop width and 360 px. The checkout has no voucher field until phase 7, and the payment page no Duitku card until phase 5. A creator who confirms a transfer gets no "new paid order" email (only free and online payments send it). Admin confirm also pays an expired transfer order (SPEC 9: a late payment still pays); stock missing then is kept in `stock_short`. Orders of a product page are refused while email is off, free ones included (SPEC 8).
- 2026-12-17: Duitku. Built and tested (TC-13, TC-14, with Duitku played by a `fetch` mock as in shopkit); browser-checked at desktop width and 360 px up to Duitku's refusal of a made-up merchant code. The keys are the settings section `kios-duitku`, visible on Pengaturan, because hidden settings cannot be saved through the settings API that encrypts the key; the payment page edits that section through the same API. An online order goes straight from checkout to Duitku. The creator cannot confirm an online order by hand (only Duitku's answer pays it, AGENTS.project.md); money that does not fit (wrong amount, a cancelled order, a second payment) is noted on the order's timeline for the creator to return. The real sandbox payment waits for the user's Duitku account.
- 2026-12-17: Real Duitku sandbox payment by the user, through a quick tunnel to the dev server: the order became paid by itself. "Buka Area Pembeli" still answers 404 because `/member` is phase 6.
- 2026-12-17: Area Pembeli. Phase 6 done (TC-17, TC-18, TC-19, and TC-20 for buyer sessions); browser-checked at desktop width and 360 px with chrome-devtools-axi (ego-browser's task space had closed). The migration is `kios_0005_buyers` (0004 was taken by Duitku). No branch had an email-code login: built on the starter's `reserveAttemptKeys` and `sessionHash`, with shopkit's cookie pattern. A buyer sees the product's current files and links, also of a product deleted since (soft delete). Unpaid orders link to their order page.
- 2026-12-17: Vouchers. Phase 7 done (TC-10, and the voucher half of TC-09); browser-checked with chrome-devtools-axi at desktop width and 360 px, with a real order using a voucher. Choices within SPEC 12, after the accepted prototype: a voucher's days are the store's (`YYYY-MM-DD`, both ends included); no products picked means all products; a percentage rounds down; a discount that would leave Rp1 to Rp999 leaves Rp1.000 (no method takes less); use is counted from orders that are not cancelled or expired, so expiry releases it with no bookkeeping; a voucher can be deleted (orders keep its code). The checkout's "Pakai" asks `POST /api/kios/voucher` (30 checks per client per 15 minutes, so private codes cannot be guessed); a code typed but not applied is applied on "Beli Sekarang". Shown vouchers sit in the cached product data with their days and are filtered when the page renders. The sidebar has a "Pemasaran" group for Voucher, as in the prototype.
- 2026-12-17: Starter synced (locale catalog, `nav.hide`). Beranda and statistics. Phase 8 done (TC-21); browser-checked with chrome-devtools-axi at desktop width and 360 px, with hits from the real storefront. Choices within SPEC 13: a view is a storefront page or a product page (not the checkout); a click is a link followed inside a block (also inside a text block), so the profile's social links are not counted and a video block has no "Statistik"; the editor's preview (a frame) counts nothing, but the creator's own visits do; sales count on the day they were paid, revenue is what buyers paid (unique code included); conversion is paid orders per product page view, so direct checkout links can push it over 100%. A client is counted at most 60 times a minute, in the isolate's memory only (a stored limit would double the row writes). `?blok=<id>` shows one block. The chart is two of the starter's `BarChart`s, not the prototype's paired bars. The setup checklist hides once complete.
- 2026-12-17: Sidebar groups Menu, Penjualan, and Sistem (user's choice); Voucher moved from "Pemasaran" to "Penjualan". "Pemasaran" can return with later marketing features.
- 2026-12-17: End to end. Phase 9 done: TC-22 passed with ego-browser at desktop width and 360 px, from `/setup` on an empty store to the buyer's download (the file compared byte for byte), plus empty states, form errors, and pages whose API is unreachable. Fixed on the way: the checkout of a closed shop says "Toko belum menerima pesanan." instead of offering a button that fails; the order page's content passed its card's right edge at 360 px; Pembayaran showed its loading skeleton forever when its data failed to load; the empty editor now mentions digital products. `README.md` and `src/project/installer.json` written.
- 2026-12-17: Released `kioslink/v0.1.0` (user asked).
