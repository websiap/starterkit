# Handoff: Kioslink

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-17)

- Repository and branch: `usecase/kioslink` in `../websiap-starterkit-kioslink`, branched from `main` at `eede865`. Committed locally, not pushed.
- Phases 0 to 6 done (PLAN): pages and blocks, Tampilan, digital products, checkout with bank transfer, Duitku, and Area Pembeli. The user made a real Duitku sandbox payment through a quick tunnel to the dev server; the order became Lunas by itself.
- Uncommitted: none.
- Checks: `bun run init-project --check`, `bun run check`, `bun run test` (752 passed, 7 skipped), and `bun run build` pass. Browser-checked with ego-browser at desktop width and 360 px.

## Next

1. Phase 7, Vouchers (SPEC 12): `kios_vouchers`, `kios_voucher_products`, the checkout's voucher field, and the admin list. See PLAN.

## What exists

- `docs/kioslink/SPEC.md` (approved), `PLAN.md` (phases 0 to 9), `research/lynk-id.md` (the reference product), `prototypes/` (accepted).
- `AGENTS.project.md`: terms and project rules.
- `src/project/config.ts` (disabled `home`, `notes`), `src/project/env.d.ts` (`FILES`), `src/project/filters.ts` (admins land on `/admin`), R2 in `wrangler.jsonc`.
- `src/features/kios/`:
  - Durable Object: `plugin.ts` (RPC `kios*`, `afterWrite` clears the storefront cache, `alarm` checks Duitku, expires orders, retries mail; `serverApi` `/api/webhook/duitku`), `migrations.ts` (`kios_0001` to `kios_0005_buyers`), `server.ts` (profile and theme), `pages.ts`, `products.ts`, `storefront.ts`, `cache.ts`, `orders.ts` (checkout write, order page, admin list, actions, CSV, expiry, `markPaid`, `scheduleAlarm`), `online.ts` (Duitku transactions, callback, checks, the `alarm`), `duitku.ts` (Duitku's API, copied from shopkit), `payments.ts` (bank accounts, Duitku view, `shopState`), `buyer.ts` and `buyers.ts` (Area Pembeli: codes, sessions, purchases, downloads), `emails.ts` (order mail through the starter's outbox).
  - Rules (browser-safe): `contract.ts`, `blocks.ts`, `sanitize.ts`, `block-input.ts`, `theme.ts`, `profile.ts`, `product.ts`, `order.ts` (checkout checks, quote, statuses, filters, payment settings, CSV), `time.ts` (store time zone), `settings.ts` (`kios.timezone` and the Duitku section `kios-duitku` on Pengaturan; `kios.uniqueCode`, `kios.expiryHours` hidden, edited on the payment page).
  - Worker: `http.ts` (route helpers, `orderAnswer` delivers queued mail), `media.ts`, `product-input.ts`, admin APIs under `routes/api/admin/kios/` (also `pembayaran`, `pesanan`, `pesanan/csv`, `pesanan/:number`, `pesanan/:number/aksi`), public APIs `POST /api/kios/pesanan`, `/api/kios/pesanan/:number/transfer`, and `/api/kios/pesanan/:number/online`, Duitku's callback `/api/webhook/duitku`, Area Pembeli `/member` and `/member/unduh/:fileId` with `/api/kios/member/{kode,masuk,keluar}` (cookie `kios_pembeli`), admin `pembayaran/tes` (Uji koneksi), public pages `/`, `/h/:slug`, `/p/:code`, `/p/:code/checkout`, `/pesanan/:number`, `/media/:key`.
  - Storefront: `site/Storefront.tsx`, `site/Order.tsx` (checkout and order page), `site/checkout.ts` (their only script), `site/render.tsx`, `site/store.css`, `site/icons.tsx`, `site/fonts/`.
  - Admin: `admin/Halaman.tsx`, `admin/ProductForm.tsx`, `admin/Tampilan.tsx`, `admin/Pesanan.tsx` (`/admin/pesanan`, `?order=` opens the drawer), `admin/Pembayaran.tsx` (`/admin/settings/payment`), `BlockForm.tsx`, `ImageField.tsx`, `labels.ts`, `Beranda.tsx`, `AppHome.tsx`; `app/image.ts`.
  - Tests: `kios`, `blocks`, `sanitize`, `media`, `halaman`, `tampilan`, `products`, `orders`, `online`, `buyers` (`*.test.ts`).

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
- Local data has the user's real Duitku sandbox keys (entered by the user; never print them) and paid online order `KL-261217-0004`.
- Signing in to Area Pembeli locally: mail goes to a dummy SMTP host, so read the code from `mail_outbox` (`ref = 'kios:buyer-code'`) in `.wrangler/state/v3/do/*/<id>.sqlite` with `sqlite3 -readonly`.
- Testing Duitku's callback locally: run the dev server with `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=.trycloudflare.com` and `cloudflared --config <empty file> tunnel --url http://localhost:<port>` (this Mac's `/usr/local/etc/cloudflared/config.yaml` enables `proxy-dns`, which quick tunnels refuse), then use the store through the tunnel's address.
- Local data has mail turned on with a made-up SMTP host (`smtp.contoh-lokal.test`) so the shop takes orders; its mail stays in the outbox and fails. Replace it with a real SMTP server in Pengaturan > Email to see the mail. Local data also has one bank account and order `KL-261217-0001` (paid).
- Orders need email set up (SPEC 8). Tests turn it on with an unreadable password (`orders.test.ts`, `enableMail`), so delivery never opens a socket.
- A setting saved elsewhere reaches a product page within about a minute (browser cache 60 s, Worker isolate cache 30 s).
