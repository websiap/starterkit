# Handoff: Kioslink

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-17)

- Repository and branch: `usecase/kioslink` in `../websiap-starterkit-kioslink`, branched from `main` at `eede865`. Committed locally, not pushed.
- Phases 0 to 4 done (PLAN): pages and blocks, Tampilan, digital products, and now checkout, orders, and bank transfer. A visitor buys at `/p/:code/checkout`, pays by transfer, presses "Sudah Transfer" on `/pesanan/:number?s=`, and the creator confirms on `/admin/pesanan`. Free products are paid at once.
- Uncommitted: none.
- Checks: `bun run init-project --check`, `bun run check`, `bun run test` (735 passed, 7 skipped), and `bun run build` pass. Browser-checked with ego-browser at desktop width and 360 px.

## Next

1. Phase 5, Duitku (SPEC 9): secret settings, `duitku.ts`, `online.ts`, `/api/webhook/duitku` (`serverApi`), status checks in the alarm (`orders.runAlarm`), copied from shopkit with its tests. `ShopState.online` is `false` in `payments.ts` until then; the checkout and `checkCheckout` already handle `online` (minimum Rp10.000). The payment page (`admin/Pembayaran.tsx`) gets the Duitku card. Paying an order goes through `markPaid` in `orders.ts` (`notifyCreator` true for online). TC-13, TC-14. A real sandbox payment needs the user's Duitku sandbox account.

## What exists

- `docs/kioslink/SPEC.md` (approved), `PLAN.md` (phases 0 to 9), `research/lynk-id.md` (the reference product), `prototypes/` (accepted).
- `AGENTS.project.md`: terms and project rules.
- `src/project/config.ts` (disabled `home`, `notes`), `src/project/env.d.ts` (`FILES`), `src/project/filters.ts` (admins land on `/admin`), R2 in `wrangler.jsonc`.
- `src/features/kios/`:
  - Durable Object: `plugin.ts` (RPC `kios*`, `afterWrite` clears the storefront cache, `alarm` runs expiry and mail retries), `migrations.ts` (`kios_0001` to `kios_0003_orders`), `server.ts` (profile and theme), `pages.ts`, `products.ts`, `storefront.ts`, `cache.ts`, `orders.ts` (checkout write, order page, admin list, actions, CSV, expiry, alarm), `payments.ts` (bank accounts, `shopState`), `emails.ts` (order mail through the starter's outbox).
  - Rules (browser-safe): `contract.ts`, `blocks.ts`, `sanitize.ts`, `block-input.ts`, `theme.ts`, `profile.ts`, `product.ts`, `order.ts` (checkout checks, quote, statuses, filters, payment settings, CSV), `time.ts` (store time zone), `settings.ts` (`kios.timezone` on Pengaturan; `kios.uniqueCode`, `kios.expiryHours` hidden, edited on the payment page).
  - Worker: `http.ts` (route helpers, `orderAnswer` delivers queued mail), `media.ts`, `product-input.ts`, admin APIs under `routes/api/admin/kios/` (also `pembayaran`, `pesanan`, `pesanan/csv`, `pesanan/:number`, `pesanan/:number/aksi`), public APIs `POST /api/kios/pesanan` and `/api/kios/pesanan/:number/transfer`, public pages `/`, `/h/:slug`, `/p/:code`, `/p/:code/checkout`, `/pesanan/:number`, `/media/:key`.
  - Storefront: `site/Storefront.tsx`, `site/Order.tsx` (checkout and order page), `site/checkout.ts` (their only script), `site/render.tsx`, `site/store.css`, `site/icons.tsx`, `site/fonts/`.
  - Admin: `admin/Halaman.tsx`, `admin/ProductForm.tsx`, `admin/Tampilan.tsx`, `admin/Pesanan.tsx` (`/admin/pesanan`, `?order=` opens the drawer), `admin/Pembayaran.tsx` (`/admin/settings/payment`), `BlockForm.tsx`, `ImageField.tsx`, `labels.ts`, `Beranda.tsx`, `AppHome.tsx`; `app/image.ts`.
  - Tests: `kios`, `blocks`, `sanitize`, `media`, `halaman`, `tampilan`, `products`, `orders` (`*.test.ts`).

## Good to know

- Prototypes: `python3 -m http.server -d docs/kioslink/prototypes 8080`; data is in the browser's `localStorage`.
- Browser checks: the user prefers ego-browser (`ego-browser skill` for its guide). For 360 px, call `Emulation.setDeviceMetricsOverride` after `goto`, not before (a navigation drops it). A YouTube iframe looks black until scrolled into view (lazy loading).
- Digital files (`d-` keys) are never served by `/media`; a soft-deleted product keeps its files and images for its buyers.
- `ego-browser`: a screenshot of `/admin/halaman` can hang (its preview iframe); `page.evaluate` still works there.
- Tests that change SQL directly must call `invalidateStorefront(sql)` and `forgetStorefront()`, or the storefront shows cached data.
- Reuse sources per phase are named in PLAN; read them with `git show origin/usecase/<name>:<path>`.
- Shopkit's Duitku has not had a real sandbox payment yet (its handoff); Phase 5 needs the user's Duitku sandbox account.
- R2 must be enabled on the Cloudflare account before the first deploy.
- The research used a test account on lynk.id with test data ("[Tes]" link and product); nothing there is needed by this project.
- Dev: `bun run dev` (other worktrees' servers use 5173 and 5174; this session ran `bun run dev --port 5180 --strictPort`); local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Local data has mail turned on with a made-up SMTP host (`smtp.contoh-lokal.test`) so the shop takes orders; its mail stays in the outbox and fails. Replace it with a real SMTP server in Pengaturan > Email to see the mail. Local data also has one bank account and order `KL-261217-0001` (paid).
- Orders need email set up (SPEC 8). Tests turn it on with an unreadable password (`orders.test.ts`, `enableMail`), so delivery never opens a socket.
- A setting saved elsewhere reaches a product page within about a minute (browser cache 60 s, Worker isolate cache 30 s).
