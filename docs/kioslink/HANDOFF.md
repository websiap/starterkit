# Handoff: Kioslink

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-31)

- Release `0.2.2` is prepared locally on `usecase/kioslink` (not pushed, tagged, or released yet), merged with the starter up to `38c03d513`. Latest published tag: `kioslink/v0.2.1` (`131e61f45`).
- Changes since `kioslink/v0.2.1` come solely from the starter (`src/features/kios/` is unchanged): admin password confirmation for admin account changes (`auth.confirmAdminChanges`), rate limiting wrong current passwords on password change, table filter/search race fix (`Pengguna`), and MCP connection setup guides plus named/expiring manual tokens (`mcp_0004_token_names`).
- New migration since `0.2.1`: `mcp_0004_token_names` (adds `name` column to `mcp_grants`). Databases upgraded to `0.2.2` cannot return to `0.2.1`.
- Prepared in this branch: `## 0.2.2` in `src/project/release-notes.md`, and a `v0.2.1` → `v0.2.2` upgrade test in `src/features/kios/upgrade.test.ts` covering all data tables (plus `mcp_grants`, `mail_outbox`, `kios_buyer_codes`, `kios_buyer_sessions`).
- Checks passed: `bun run check`, `bun run init-project --check`, and `bun run test --maxWorkers=2` (101 files, 989 passed, 8 skipped).

## Next

1. Review and release `kioslink/v0.2.2` (push commit, build/tag when approved).
2. Possible follow-ups, only if the user asks: one button that sends all given-up emails again; a successful test email that clears the warning by itself (needs a change in the starter's mail plugin).
3. Only the user can do: 16.5 (real Meta and GA4 ids) and a real Duitku payment. Do not ask for keys.
4. Choices of phase 18 the user may still change (SPEC, decision 30): one answer per question, at most 30 choices, a duplicate starts at 0 sold, TikTok videos allowed.

## What exists

- `docs/kioslink/SPEC.md` (approved), `PLAN.md` (step status and log), `research/lynk-id.md` (the reference product; its Open API checked again on 2026-12-26), `prototypes/` (accepted, version 1 screens only).
- `AGENTS.project.md`: terms and project rules.
- `src/project/installer.json` (the installer's title and description), `src/project/config.ts` (disabled `home`, `notes`), `src/project/env.d.ts` (`FILES`), `src/project/filters.ts` (admins land on `/admin`), R2 in `wrangler.jsonc`.
- `src/features/kios/`:
  - Durable Object: `stats.ts` (`recordHit`, `readStats`, `readHome`), `vouchers.ts` (admin list and save, `voucherFor` used by the order write, the checkout's rate-limited `checkVoucher`, `shownVouchers` for product pages), `plugin.ts` (RPC `kios*`, `afterWrite` clears the storefront cache, `alarm` checks Duitku, expires orders, retries mail; `serverApi` `/api/webhook/duitku`), `migrations.ts` (`kios_0001` to `kios_0015_product_video`), `server.ts` (profile and theme), `pages.ts`, `products.ts`, `storefront.ts`, `cache.ts`, `orders.ts` (checkout write, order page, admin list, actions, CSV, expiry, `markPaid`, `scheduleAlarm`), `online.ts` (Duitku transactions, callback, checks, the `alarm`), `duitku.ts` (Duitku's API, copied from shopkit), `payments.ts` (bank accounts, Duitku view, `shopState`), `buyer.ts` and `buyers.ts` (Area Pembeli: codes, sessions, purchases, downloads), `emails.ts` (order mail through the starter's outbox).
  - Rules (browser-safe): `stat.ts` (hits, periods, conversion), `voucher.ts` (form rules, `voucherDiscount`, shown-voucher days), `contract.ts`, `blocks.ts`, `sanitize.ts`, `block-input.ts`, `theme.ts`, `profile.ts`, `product.ts`, `order.ts` (checkout checks, quote, statuses, filters, payment settings, CSV), `time.ts` (store time zone), `settings.ts` (`kios.timezone` and the Duitku section `kios-duitku` on Pengaturan; `kios.uniqueCode`, `kios.expiryHours` hidden, edited on the payment page).
  - Worker: `http.ts` (route helpers, `orderAnswer` delivers queued mail), `media.ts`, `product-input.ts`, admin APIs under `routes/api/admin/kios/` (also `pembayaran`, `pesanan`, `pesanan/csv`, `pesanan/:number`, `pesanan/:number/aksi`), public APIs `POST /api/kios/pesanan`, `/api/kios/pesanan/:number/transfer`, and `/api/kios/pesanan/:number/online`, Duitku's callback `/api/webhook/duitku`, the checkout's `POST /api/kios/voucher`, the beacon's `POST /api/kios/hit`, admin `/api/admin/kios/statistik` and `beranda`, admin `/api/admin/kios/voucher` and `voucher/:id`, Area Pembeli `/member` and `/member/unduh/:fileId` with `/api/kios/member/{kode,masuk,keluar}` (cookie `kios_pembeli`), admin `pembayaran/tes` (Uji koneksi), public pages `/`, `/h/:slug`, `/p/:code`, `/p/:code/checkout`, `/pesanan/:number`, `/media/:key`.
  - Flash sale: `flash.ts` (rules, `atMoment`: the price at a moment), `flashes.ts` (SQL), `site/flash.ts` (countdown), `site/produk.ts` (product page's script). Cached data holds a sale's times; every page and order asks for the price at its own moment.
  - Add-ons: `addon.ts` (rules, `chosenAddons`), `addons.ts` (SQL; ids stay when a product is saved, an ordered add-on is only marked removed), `files.ts` and `admin/FilesField.tsx` (files and links of products and add-ons).
  - Formatted text: `description.ts` (`typedHtml`, `plainToHtml`, `plainText`, `imagesIn`), `product-input.ts` (`descriptionInput` sanitises), `admin/HtmlField.tsx`. `description_html` null means the plain text of version 1. The text block uses the same `typedHtml`; its stored HTML is kept when the form sends it back unchanged (`stored` in `readBlockData`), and `formHtml` opens a stored text without a tag as a paragraph.
  - Import: `lynk.ts` (API client, in the Worker), `lynk-map.ts` (block to product and notes, pure), `import.ts` (description, image), `admin/Impor.tsx`. The routes answer key errors with 422, never 401: the SPA would sign the admin out. For a browser check without a key, point `BASE` in a scratch copy at a small local server that plays the API.
  - Reviews: `review.ts` (rules), `reviews.ts` (SQL; `tally` keeps the product's number and sum in the same write), `site/Reviews.tsx`, `site/Ulasan.tsx`, `admin/Ulasan.tsx`.
  - Questions, units sold, video (SPEC 26): a question with `choices` is a list, without it free text (`product.ts`, `checkCheckout` in `order.ts`). `sold_count` is on every product; only `countSold` in `orders.ts` raises it, from `markPaid` and a free order. `video.ts` holds the address rules, `VideoFrame` in `site/Storefront.tsx` the embed.
  - Failing email (SPEC 27): `mail-state.ts` (reads `mail_outbox`, retry after the settings are saved), `mail-reason.ts` (plain words, browser-safe), `MailAlerts` in `admin/Beranda.tsx`. Routes deliver with `kiosDeliverMail`, which also points the alarm at the next retry. What buyers are told (`forBuyers`) must never depend on a sign-in code's outcome.
  - Tracking: `tracking.ts` (ids, mode, the visitor's choice; pure), `trackings.ts` (SQL), `site/lacak.ts` (consent bar, tags, events), `site/policy.ts` (the Content-Security-Policy of every storefront page, by hash), `site/inline.ts` (the inline scripts: fixed text only, page data goes in `data-` attributes or JSON), `site/Thanks.tsx`. `private: true` in `storePage` marks the order page and Area Pembeli: no other host, no tags. After a refusal `lacak.ts` adds a stricter policy to the page, because GA4 sends what it still holds when the page closes.
  - Storefront: `site/Storefront.tsx` ( each block sits in a `.k-block[data-block]` with `display: contents`), `site/Order.tsx` (checkout and order page), `site/checkout.ts` (their only script), `site/render.tsx`, `site/store.css`, `site/icons.tsx`, `site/fonts/`.
  - Admin: `admin/Halaman.tsx`, `admin/ProductForm.tsx`, `admin/Tampilan.tsx`, `admin/Pesanan.tsx` (`/admin/pesanan`, `?order=` opens the drawer), `admin/Pembayaran.tsx` (`/admin/settings/payment`), `admin/Voucher.tsx` (`/admin/voucher`, sidebar group "Penjualan"), `Beranda.tsx`, `Statistik.tsx` (`/admin/statistik`, `?hari=`, `?blok=`), `PeriodTabs.tsx`, `BlockForm.tsx`, `ImageField.tsx`, `labels.ts`, `AppHome.tsx`; `app/image.ts`.
  - Tests: `kios`, `blocks`, `sanitize`, `media`, `halaman`, `tampilan`, `products`, `orders`, `online`, `buyers`, `vouchers`, `stats`, `flash`, `addon`, `description`, `text-block`, `import`, `reviews`, `tracking`, `mail`, `upgrade` (rows of a v0.1.0 store and a v0.2.1 store) (`*.test.ts`).

## Good to know

- Fake SMTP for a browser check: a small TLS server on 127.0.0.1 with a certificate from a throwaway CA; start the dev server with `NODE_EXTRA_CA_CERTS=<ca.pem>` and use host `127.0.0.1`.

- Found while planning version 2, true of today's code:
  - The order page's address holds the order's secret (`?s=`). Never load a third-party script there or in Area Pembeli (SPEC 20).
  - The dev server's policy allows inline scripts (Vite); check policy work on the built app (`vite preview` in a scratch copy; restart it after a build).
  - `stale-while-revalidate=300` can show a page up to 6 minutes old.
- The removed tracking code of donations is in git at `d3d878b17` (`git show d3d878b17:src/features/donations/public/tracking-tags.ts`).

- Browser checks of version 2 run on a scratch copy of the tree with its own empty data, on port 5180, so the user's local data stays as it is. Open it as `http://kios-uji.localhost:5180`: cookies ignore the port.
- Checking an empty store without touching local data: copy the tree elsewhere (`git archive HEAD | tar -x -C <dir>`, then `cp -cR node_modules <dir>/`), run `bun run dev --port 5190` there, and open it as `http://kios-baru.localhost:5190`: its own host name keeps its session cookie apart from the other `localhost` servers.
- ego-browser's device emulation lasts one round: set it again in every script, and after every navigation. Wait about half a second after a drawer or dialog opens before clicking in it.
- Prototypes: `python3 -m http.server -d docs/kioslink/prototypes 8080`; data is in the browser's `localStorage`.
- Browser checks: the user prefers ego-browser (`ego-browser skill` for its guide). For 360 px, call `Emulation.setDeviceMetricsOverride` after `goto`, not before (a navigation drops it). A YouTube iframe looks black until scrolled into view (lazy loading).
- Digital files (`d-` keys) are never served by `/media`; a soft-deleted product keeps its files and images for its buyers.
- `ego-browser`: a screenshot of `/admin/halaman` can hang (its preview iframe); `page.evaluate` still works there.
- Tests that change SQL directly must call `invalidateStorefront(sql)` and `forgetStorefront()`, or the storefront shows cached data.
- Reuse sources per phase are named in PLAN; read them with `git show origin/usecase/<name>:<path>`.
- R2 must be enabled on the Cloudflare account before the first deploy.
- The research used a test account on lynk.id with test data ("[Tes]" link and product); nothing there is needed by this project.
- Dev: `bun run dev` (other worktrees' servers use 5173 and 5174; this session ran `bun run dev --port 5180 --strictPort`); local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Local data has the user's real Duitku sandbox keys (entered by the user; never print them) and paid online order `KL-261217-0004`. It also has vouchers `HEMAT10` (shown, 10% up to Rp10.000, minimum Rp20.000, quota 50) and `RAHASIA5` (private, Rp5.000), and pending transfer order `KL-261217-0005` that used `HEMAT10`.
- chrome-devtools-axi: use `CHROME_DEVTOOLS_AXI_SESSION=<name>`; refs go stale after every action, so re-snapshot (or drive the page with `eval`) before the next click. For 360 px use `emulate --viewport 360x800x1,mobile,touch` (`resize` stops at 500 px); `screenshot` then reports BROWSER_ERROR but still saves the file.
- Signing in to Area Pembeli locally: mail goes to a dummy SMTP host, so read the code from `mail_outbox` (`ref = 'kios:buyer-code'`) in `.wrangler/state/v3/do/*/<id>.sqlite` with `sqlite3 -readonly`.
- Testing Duitku's callback locally: run the dev server with `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.trycloudflare.com` and `cloudflared --config <empty file> tunnel --url http://localhost:<port>` (this Mac's `/usr/local/etc/cloudflared/config.yaml` enables `proxy-dns`, which quick tunnels refuse), then use the store through the tunnel's address.
- Local data has mail turned on with a made-up SMTP host (`smtp.contoh-lokal.test`) so the shop takes orders; its mail stays in the outbox and fails. Replace it with a real SMTP server in Pengaturan > Email to see the mail. Local data also has one bank account and order `KL-261217-0001` (paid).
- Tests may time out at 5 s when the machine is busy (three did once, in unrelated files); run again before looking for a cause.
- Orders need email set up (SPEC 8). Tests turn it on with an unreadable password (`orders.test.ts`, `enableMail`), so delivery never opens a socket.
- A setting saved elsewhere reaches a product page within about a minute (browser cache 60 s, Worker isolate cache 30 s).
