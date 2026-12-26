# Kioslink: build plan

Status: Phases 0 to 9 done; released as `kioslink/v0.1.0` (2026-12-17). Version 2 (phases 10 to 18), approved on 2026-12-26: released as `kioslink/v0.2.0`; 16.5 waits for the user. Phase 19 released as `kioslink/v0.2.1`. Requirements: [`SPEC.md`](SPEC.md). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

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

### Version 2: complete the digital product

SPEC sections 16 to 25, in the order the user approved (decision 28):

- Flash sale first: it brings the "price changed" check at checkout, which add-ons need too.
- Add-ons before import, because imported products carry add-ons.
- Descriptions before import, so imported ones keep their formatting; then import, which lets a lynk.id seller move over.
- Reviews need nothing but paid orders.
- Tracking last: its security policy covers every page, so it comes when the pages and their inline scripts are final.

Migrations are numbered in build order and renumbered if the order changes. All work stays in `src/features/kios/`; no step needs the starter first. In the sources below, `<name>:<file>` is `src/features/<name>/<file>` on `origin/usecase/<name>`; read it with `git show`, copy it with its tests.

### 10. Version 2 setup

- [x] SPEC sections 16 to 25 approved by the user (2026-12-26), the answers written as decisions 14 to 28. No prototypes (decision 27).

Exit: the user approved the requirements. Tests: none (documents).

### 11. Flash sale (SPEC 17)

Reuse: `kios` itself for the pattern (stock taken and released in `orders.ts`, `runningVouchers` in `voucher.ts` for data cached with its dates, `time.ts`); shopkit:`orders.ts` (`expectedTotal`, answer 409 with fresh numbers) and its `checkout.test.ts`; event:`app/tickets/status.ts` (scheduled, running, ended, sold out as one label). No branch has a flash sale or a countdown for a price.

- [x] 11.1 The total the buyer saw goes with every order; a different one answers 409 and the checkout shows the new total. TC-28 for an ordinary price change.
- [x] 11.2 Migration `kios_0008_flash_sales`; pure rules in `flash.ts` (form, state at a moment, price at a moment); quota taken and released next to stock; voucher refused.
- [x] 11.3 Product form section with "Hentikan flash sale"; mark in the order detail.
- [x] 11.4 Cards, product page, checkout, countdown; cache time cut at the start and end of a sale.

Exit: a price drops and returns by itself at the set times, and no buyer pays a price they did not see. Tests: TC-26, TC-27, TC-28, TC-29, TC-30, TC-31.

### 12. Add-ons (SPEC 18)

Reuse: resto:`plugin.ts` and `bills.ts` (`resto_bill_item_modifiers`: name and price kept as they were, required, foreign and duplicate choices refused) with the cases of `bills.test.ts`; the file fields of `kios` (`ProductForm.tsx`, `media.ts`, `buyers.ts`). shopkit:`bundle.ts` was looked at and does not fit: it prices groups of whole products in a cart.

- [x] 12.1 Migration `kios_0009_addons`; rules in `addon.ts`; add-ons keep their ids when the product is saved (orders point at them), unlike product files, which are rewritten; `unusedKeys` also looks at `kios_addon_files`; duplicating copies them.
- [x] 12.2 `quote` and `createOrder` count add-ons; order page, emails, order detail, CSV.
- [x] 12.3 Product form section; checkboxes and live total at checkout.
- [x] 12.4 Area Pembeli: bought add-ons with their files, downloaded on a path of their own.

Exit: a buyer adds an extra, pays one total, and gets its files; a buyer without it cannot reach them. Tests: TC-32, TC-33, TC-34, TC-35, TC-36.

### 13. Formatted descriptions (SPEC 25)

Reuse: `kios` `sanitize.ts` with its tests, the text block's form (`BlockForm.tsx`), `ImageField.tsx` for the upload, `unusedKeys` in `pages.ts`.

- [x] 13.1 Migration `kios_0010_descriptions` (`description_html`, null for old text); plain text to HTML in `description.ts`; sanitised in the route like the text block; page, meta description, duplicate, `unusedKeys`.
- [x] 13.2 One HTML field for the text block and the product form, with format buttons and image upload.
- [x] 13.3 Added on 2026-12-26: the text block reads typed text like a description; blocks of version 1 stay until their text is edited (TC-65).

Exit: a creator formats a description, and every description of version 1 looks as before. Tests: TC-57, TC-58, TC-59, TC-60, TC-65.

### 14. Import from lynk.id (SPEC 21)

Reuse: blog:`media/import.ts` (image from an address: `https` at every step, 3 redirects, time and size limits, `fetch` passed in for tests), with `storeImage`'s type check from `kios` `media.ts`; keepit:`import.ts` and `app/Import.tsx` (importing twice changes nothing, one part at a time, list of problems); phase 13's sanitised descriptions. The API's shape: `research/lynk-id.md` and https://api.lynk.id/openapi.yaml, read again when this phase starts.

- [x] 14.1 `lynk.ts`: list with cursors, detail, errors to messages, never logging the key. Runs in the Worker, not in the Durable Object, so no write lock is held during the network call.
- [x] 14.2 `lynk-map.ts` (pure): a block to a product and its notes, tested with the examples of the official documentation.
- [x] 14.3 Migration `kios_0011_import`; `kiosImportProduct` (one write); a block without a file cannot be shown.
- [x] 14.4 `/admin/halaman/impor`: key, list, progress, waiting on 429, what is left to do; "Perlu dilengkapi" in the editor and the form.
- [x] 14.5 Tried with a real key: on 2026-12-26 the orchestrator ran the import of `d2f1029c3` in a separate copy, with a key of the user's test account (free plan), revoked afterwards. Imported: title, formatted description, image, price and struck price, add-on, question, limit per order. A blog and an event were refused with the reason, a second import made no duplicate, a wrong key was refused, and the key was in no log and not in the local database. Findings in the research file.

Exit: a seller's digital products are in the shop, hidden, each with a list of what is missing. Tests: TC-48, TC-49, TC-50, TC-51, TC-52, TC-53, TC-54.

### 15. Reviews (SPEC 19)

Reuse: `buyers.ts` (session, "paid order with this product"), `reserveAttemptKeys`, the admin list pattern of `Pesanan.tsx`; feedback:`posts.ts` and `posts.test.ts` (counts that leave hidden comments out, one row more than a page to know if more follow). ulaslink sends people to Google reviews and stores none; no branch stores star ratings.

- [x] 15.1 Migration `kios_0012_reviews`; rules in `review.ts`; write, change, delete, hide, reply; number and sum kept on the product in the same write.
- [x] 15.2 Area Pembeli form; product page, cards, `/p/:code/ulasan` (pages by the last id, not `OFFSET`, so a page reads 21 rows); "Tampilkan ulasan".
- [x] 15.3 `/admin/ulasan`.

Exit: a buyer's stars show on the product, and a visitor who never bought cannot write one. Tests: TC-37, TC-38, TC-39, TC-40, TC-41, TC-42, TC-64.

### 16. Meta Pixel and GA4 (SPEC 20)

Reuse: donations at commit `d3d878b17` (removed from that branch on 2026-11-23 to cut its scope, still in git): `public/tracking-tags.ts` (consent before loading, both tags), `public/Tracking.tsx` (ids as JSON), `tracking.ts` (id rules), `tracking.test.ts` (no tag without an id, none on private pages). Its server events (Conversions API) stay out (decision 22). lms:`settings.ts` (GA id rule); its `site/Document.tsx` loads the tag without asking, so not that part. For the policy: vaultkit's `src/project/filters.ts` (`spaHeaders`: a hash for the inline script, the whole policy in the built app only) and `page-protection.test.ts`; it covers the starter's SPA pages, while the storefront sets its own headers in `storePage`.

- [x] 16.1 Policy and `Referrer-Policy` in `storePage`, before any tag: page data out of the inline scripts, hashes; the dev server gets a looser one, since Vite needs inline scripts. Browser pass of TC-47.
- [x] 16.2 Settings section with the mode; ids and mode in the cached storefront data; consent bar; "Pengaturan privasi".
- [x] 16.3 Events, `/terima-kasih`, purchase counted once.
- [x] 16.4 Browser check of every request, in both modes and after switching, with made-up ids.
- [ ] 16.5 (user) The events seen in the user's own Meta Events Manager and GA4 "DebugView", with real ids.

Exit: a creator sees visits and purchases in Meta and GA4 from people who agreed, and nothing leaves the order page or Area Pembeli. Tests: TC-43, TC-44, TC-45, TC-46, TC-47, TC-61, TC-62, TC-63.

### 17. Version 2 end to end

- [x] Upgrade of a database made by v0.1.0 (TC-55); full browser pass (TC-56); `README.md`, `src/project/installer.json`, and the first `src/project/release-notes.md`.

Exit: both checks pass at desktop width and 360 px. Tests: TC-55, TC-56.

### 18. Small additions to 0.2.0 (SPEC 26)

Reuse: `product.ts` and `order.ts` rules, the review counters on `kios_products` (`tally` in `reviews.ts`), `parseVideo` and the video block's embed.

- [x] 18.1 Choice questions: form, checkout, server check, import.
- [x] 18.2 Units sold: migration `kios_0014_sold`, counted where an order becomes paid.
- [x] 18.3 Product video: migration `kios_0015_product_video`, one embed for block and product.
- [x] 18.4 Browser check (TC-70), release notes.

Exit: a creator asks a choice, shows units sold, and adds a video, and existing products look as before. Tests: TC-66, TC-67, TC-68, TC-69, TC-70.

### 19. Failing email and the shop's notices, 0.2.1 (SPEC 27)

- [x] 19.1 Read failures from the starter's outbox (`mail-state.ts`); Beranda, order, "Kirim ulang email", retry when the settings are saved (TC-71, TC-72).
- [x] 19.2 Same honest answer for every address at the code request; failed codes are retried (TC-73, TC-74).
- [x] 19.3 `kios.noticeEmail` (TC-75).
- [x] 19.4 Browser check with a fake SMTP server; a v0.2.0 store opened in the new version and back.

### Last. Release

- [x] Tag `kioslink/v<version>` only when the user asks (`websiap-release`); v0.1.0, v0.2.0, and v0.2.1 done. Never deploy without an explicit request.

## Later

Events and check-in (event), video courses (lms), supports (donations), blog (blog), appointments (sapabot's Cal.com), affiliate links, email collection, physical products (shopkit), cart, landing page builder, public API and webhooks, staff accounts. Left out of version 2: product variants, "please review" emails, Conversions API (donations at `d3d878b17`), Tag Manager.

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
- 2026-12-26: Draft of version 2 (user asked: flash sale, add-ons, reviews, Meta Pixel and GA4, import from lynk.id): SPEC sections 16 to 24 and phases 10 to 16. Documents only. lynk.id's Open API read again from its official documentation, without a key. Not approved yet.
- 2026-12-26: The user approved version 2 with changes: the creator chooses whether visitors are asked before tracking, and formatted descriptions come in before the import (phase 13, later phases moved by one). No prototypes.
- 2026-12-26: Phase 11, flash sale (TC-26 to TC-31): `flash.ts` (rules, price at a moment), `flashes.ts`, `expectedTotal` with every order, countdown, cache time cut at a sale's start and end. Checked in the browser at 360 px and desktop, also a price change and the end of a sale while the checkout is open.
- 2026-12-26: Phase 12, add-ons (TC-32 to TC-36): `addon.ts`, `addons.ts`, `files.ts` (one reader for product and add-on files), `/member/unduh/add-on/:id`. Checked in the browser at 360 px and desktop: form with an upload, required choice, order, order page, Area Pembeli download.
- 2026-12-26: Phase 13, formatted descriptions (TC-57 to TC-60): `description.ts`, `admin/HtmlField.tsx` (also in the text block), images counted in `unusedKeys`. Checked in the browser at 360 px and desktop.
- 2026-12-26: Phase 14, import from lynk.id (TC-48 to TC-53): `lynk.ts`, `lynk-map.ts`, `import.ts`, `/admin/halaman/impor`. Tested with the documentation's examples and, in the browser (360 px and desktop), against a fake API. 14.5 (TC-54) waits for the user's own key.
- 2026-12-26: Phase 15, reviews (TC-37 to TC-42): `review.ts`, `reviews.ts`, forms in Area Pembeli, `/p/:code/ulasan`, `/admin/ulasan`. Checked in the browser at 360 px and desktop: a review, the reply, stars on card and product page.
- 2026-12-26: Reviews: a new review after deleting a hidden one starts hidden (TC-64, migration `kios_0013_review_holds`).
- 2026-12-26: Phase 16, Meta Pixel and GA4 (TC-43 to TC-47, TC-61 to TC-63): `tracking.ts`, `site/{policy,inline,lacak}.ts`, `/terima-kasih`, settings section Pelacakan iklan. Checked in the browser on the built app with made-up ids: every request in both modes, after a refusal, and after switching; store, videos, checkout, Area Pembeli, and previews without a policy error. Duitku's own page was not opened. 16.5 waits for the user.
- 2026-12-26: Phase 17, end to end. TC-55: a store made with v0.1.0 itself opened with version 2, everything read back the same, and `upgrade.test.ts` with its rows. TC-56 on that store: flash sale with add-on bought by transfer and downloaded at 360 px, confirmed and answered on desktop. README, installer text, `src/project/release-notes.md` (0.2.0).
- 2026-12-26: The text block keeps typed line breaks, like descriptions (user decided; TC-65): `typedHtml` in `readBlockData`, `formHtml` for blocks of version 1, `text-block.test.ts`. No migration. Block names in lists show `&` instead of `&amp;`. Checked in the browser at 360 px and desktop. The lynk.id import makes product blocks only, so it is not affected. Last change of version 2.
- 2026-12-26: Pushed at the user's request (`d2f1029c3`), CI passed. 14.5 done by the orchestrator with a real key.
- 2026-12-26: Phase 18, three additions to 0.2.0 (TC-66 to TC-70): `choices` in a question, `sold_count` counted where an order becomes paid, `video.ts` (address rules moved out of `blocks.ts`, so browser scripts load them without the sanitiser). Checked on the built app with a store upgraded from v0.1.0: form, card, product page with the video playing its preview, checkout, order at 360 px; form and order details at desktop; no policy violation.
- 2026-12-26: Phase 19, failing email made visible (TC-71 to TC-75). No migration: the outbox already recorded every failure and no page read it. Checked on a v0.2.0 store with refused and then accepted SMTP sign-ins at 1440 and 390 px; the same data opened again in v0.2.0.
- 2026-12-26: Released `kioslink/v0.2.1` (`131e61f45`), with the starter's note about files on the Backup page. CI and the Release workflow passed, the package is in the installer's bucket.
