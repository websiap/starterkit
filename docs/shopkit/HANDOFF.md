# Shopkit handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-shopkit` on `usecase/shopkit`. Commits are local; nothing is
pushed.

Phases 0 and 1 of [PLAN.md](PLAN.md) are done, and Phase 2: products with variation groups and ordered
price/stock/weight rules (`pricing.ts`, `product-form.ts`, `products.ts`, migration `shopkit_0002_products`), admin
pages `/admin/product/list`, `/admin/product/new`, `/admin/product/edit/:code`, `/admin/product/category/list`,
`/admin/inventory` (Kelola Stok), `/admin/product/stock/all/all` (Riwayat Stok), Katalog at
`/admin/product/catalog/list` (manual or by conditions, `catalog.ts`, `catalogs.ts`, migration `shopkit_0003_catalogs`); images nothing uses are deleted from
R2 on save and delete. Phase 3 steps 1–2 are done: region data synced from the wilayah app on
Pengaturan > Pengiriman (`/admin/settings/shipping`, `regions.ts`, `region-data.ts`, migration `shopkit_0004_regions`)
and the store address picks a kecamatan (`admin/DistrictPicker.tsx`). `check` and `test` are green (637 passed, 7
skipped).

## Next

Phase 3 step 3: custom couriers (rates per region: all Indonesia, province, regency, or kecamatan; flat or per kg;
"Dihitung oleh Staf"), Ambil di Toko, and weight rounding, on Pengaturan > Pengiriman (`admin/Shipping.tsx`). Rates
key on region codes from the local copy (`shopkit_regions`); show a warning for a rate whose code a later sync
removed.

## Decisions from the user (2026-12-12)

Manual courier rates first (no provider API), bank transfer only (no gateway), physical products only (no digital
delivery yet), every staff admin has full access.

Region data (2026-12-12): the source is cahyadsn's data (github.com/cahyadsn/wilayah for names and
github.com/cahyadsn/wilayah_kodepos for postal codes, both MIT, Kepmendagri No 300.2.2-2138 Tahun 2025; checked:
every village has a postal code, about 1.6 per kecamatan). It is served by the `usecase/wilayah` app, not bundled
here. Shopkit never calls that API at checkout: it keeps a local copy at kecamatan level with postal codes (about
7,800 regions), refreshed from the API by a sync button in admin; address search and per-kecamatan rates run on that
copy, and orders store full region names so code changes cannot break them.

## Good to know

- Dev server for this worktree: `bun run dev --port 5175 --strictPort` (5173 and 5174 belong to other worktrees).
  Local account `admin` / `Password123!@#`; local store name "Toko Berkah" with an address and prefix `TB-`.
- Berdu trial store used for research: berkah.berdu.pw (the user's trial login; dummy data was created there, listed
  at the end of `research/berdu-notes.md`). Berdu's import sample files were downloaded to a session scratchpad only;
  their columns are written in SPEC.md ("Import and export").
- `usecase/donations` uses wilayah.id through a cached Worker proxy (`src/features/donations/region.ts`); wilayah.id
  sends no CORS headers. The wilayah app is meant to offer a compatible shape.
- Nothing on `main` or other branches provides Indonesian region data, courier rates, carts, or customer accounts.
  Reusable: R2 media (`usecase/event` `src/features/event/media.ts`, `app/image.ts` for browser resize), Duitku
  (`usecase/event`, `usecase/infaqlink`, `usecase/donations`), QRIS matching (`usecase/qris-bridge`), email (`mail`
  plugin on `main`), password and attempt helpers (`src/features/auth/server.ts`).
- Local data is synced to region version 20260213-2cd4808e; store address: Karang Pilang, Kota Surabaya, 60222.
- The wilayah app (`usecase/wilayah`, release wilayah/v0.1.0): export `/api/v1/export/districts.json`, version
  `/api/v1/version.json`, details in its `docs/wilayah/SPEC.md` ("Files"). Its search endpoint is rate limited; sync
  uses the export only.
- Local data has one product "Kaos Polos Katun" (P-30JdI, 2×2 variations) category "Atasan", and two catalogs.
- Tailwind in dev does not see classes from files created while the server runs: restart the dev server.
- zsh: in `git show "${B}:path"` keep the braces; `$B:s...` is read as a zsh modifier.
