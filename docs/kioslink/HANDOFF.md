# Handoff: Kioslink

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-17)

- Repository and branch: `usecase/kioslink` in `../websiap-starterkit-kioslink`, branched from `main` at `eede865`. Committed locally, not pushed.
- Phases 0 to 5 built (PLAN): pages and blocks, Tampilan, digital products, checkout with bank transfer, and Duitku. Phase 5 still has one open step: a real sandbox payment, which needs the user's Duitku sandbox merchant code and API key on a deployed Worker (Duitku must reach `/api/webhook/duitku`).
- Uncommitted: none.
- Checks: `bun run init-project --check`, `bun run check`, `bun run test` (747 passed, 7 skipped), and `bun run build` pass. Browser-checked with ego-browser at desktop width and 360 px.

## Next

1. When the user has a Duitku sandbox account: deploy, enter the merchant code and API key on `/admin/settings/payment`, press "Uji koneksi", turn on "Terima pembayaran online", buy a product of at least Rp10.000 with online payment, pay in Duitku's sandbox, and check that the order becomes Lunas by itself (PLAN phase 5, second step).
2. Phase 6, Area Pembeli (SPEC 11): `/member` with email codes (`kios_buyer_codes`, `kios_buyer_sessions` as `rowlessTables`), "Pembelian Saya", downloads of `d-` files through the Worker. The paid-order email and the order page already link to `/member`. TC-17, TC-18, TC-19.

## What exists

- `docs/kioslink/SPEC.md` (approved), `PLAN.md` (phases 0 to 9), `research/lynk-id.md` (the reference product), `prototypes/` (accepted).
- `AGENTS.project.md`: terms and project rules.
- `src/project/config.ts` (disabled `home`, `notes`), `src/project/env.d.ts` (`FILES`), `src/project/filters.ts` (admins land on `/admin`), R2 in `wrangler.jsonc`.
- `src/features/kios/`:
  - Durable Object: `plugin.ts` (RPC `kios*`, `afterWrite` clears the storefront cache, `alarm` checks Duitku, expires orders, retries mail; `serverApi` `/api/webhook/duitku`), `migrations.ts` (`kios_0001` to `kios_0004_online`), `server.ts` (profile and theme), `pages.ts`, `products.ts`, `storefront.ts`, `cache.ts`, `orders.ts` (checkout write, order page, admin list, actions, CSV, expiry, `markPaid`, `scheduleAlarm`), `online.ts` (Duitku transactions, callback, checks, the `alarm`), `duitku.ts` (Duitku's API, copied from shopkit), `payments.ts` (bank accounts, Duitku view, `shopState`), `emails.ts` (order mail through the starter's outbox).
  - Rules (browser-safe): `contract.ts`, `blocks.ts`, `sanitize.ts`, `block-input.ts`, `theme.ts`, `profile.ts`, `product.ts`, `order.ts` (checkout checks, quote, statuses, filters, payment settings, CSV), `time.ts` (store time zone), `settings.ts` (`kios.timezone` and the Duitku section `kios-duitku` on Pengaturan; `kios.uniqueCode`, `kios.expiryHours` hidden, edited on the payment page).
  - Worker: `http.ts` (route helpers, `orderAnswer` delivers queued mail), `media.ts`, `product-input.ts`, admin APIs under `routes/api/admin/kios/` (also `pembayaran`, `pesanan`, `pesanan/csv`, `pesanan/:number`, `pesanan/:number/aksi`), public APIs `POST /api/kios/pesanan`, `/api/kios/pesanan/:number/transfer`, and `/api/kios/pesanan/:number/online`, Duitku's callback `/api/webhook/duitku`, admin `pembayaran/tes` (Uji koneksi), public pages `/`, `/h/:slug`, `/p/:code`, `/p/:code/checkout`, `/pesanan/:number`, `/media/:key`.
  - Storefront: `site/Storefront.tsx`, `site/Order.tsx` (checkout and order page), `site/checkout.ts` (their only script), `site/render.tsx`, `site/store.css`, `site/icons.tsx`, `site/fonts/`.
  - Admin: `admin/Halaman.tsx`, `admin/ProductForm.tsx`, `admin/Tampilan.tsx`, `admin/Pesanan.tsx` (`/admin/pesanan`, `?order=` opens the drawer), `admin/Pembayaran.tsx` (`/admin/settings/payment`), `BlockForm.tsx`, `ImageField.tsx`, `labels.ts`, `Beranda.tsx`, `AppHome.tsx`; `app/image.ts`.
  - Tests: `kios`, `blocks`, `sanitize`, `media`, `halaman`, `tampilan`, `products`, `orders`, `online` (`*.test.ts`).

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
- Local data has Duitku keys made up for a browser check (`DS00000`; the sandbox refuses them) with online payment turned off, and an online order `KL-261217-0002` that will expire.
- Local data has mail turned on with a made-up SMTP host (`smtp.contoh-lokal.test`) so the shop takes orders; its mail stays in the outbox and fails. Replace it with a real SMTP server in Pengaturan > Email to see the mail. Local data also has one bank account and order `KL-261217-0001` (paid).
- Orders need email set up (SPEC 8). Tests turn it on with an unreadable password (`orders.test.ts`, `enableMail`), so delivery never opens a socket.
- A setting saved elsewhere reaches a product page within about a minute (browser cache 60 s, Worker isolate cache 30 s).
