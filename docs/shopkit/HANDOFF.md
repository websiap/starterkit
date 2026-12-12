# Shopkit handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-shopkit` on `usecase/shopkit`. Commits are local; nothing is
pushed.

Phases 0 and 1 of [PLAN.md](PLAN.md) are done, and Phase 2: products with variation groups and ordered
price/stock/weight rules (`pricing.ts`, `product-form.ts`, `products.ts`, migration `shopkit_0002_products`), admin
pages `/admin/product/list`, `/admin/product/new`, `/admin/product/edit/:code`, `/admin/product/category/list`,
`/admin/inventory` (Kelola Stok), `/admin/product/stock/all/all` (Riwayat Stok), Katalog at
`/admin/product/catalog/list` (manual or by conditions, `catalog.ts`, `catalogs.ts`, migration `shopkit_0003_catalogs`); images nothing uses are deleted from
R2 on save and delete. `check` and `test` are green (628 passed, 7 skipped).

## Next

Phase 3 (regions and shipping), starting with choosing the Indonesian region dataset and its license; ask the user
before bundling one.

## Decisions from the user (2026-12-12)

Manual courier rates first (no provider API), bank transfer only (no gateway), physical products only (no digital
delivery yet), every staff admin has full access.

## Good to know

- Dev server for this worktree: `bun run dev --port 5175 --strictPort` (5173 and 5174 belong to other worktrees).
  Local account `admin` / `Password123!@#`; local store name "Toko Berkah" with an address and prefix `TB-`.
- Berdu trial store used for research: berkah.berdu.pw (the user's trial login; dummy data was created there, listed
  at the end of `research/berdu-notes.md`). Berdu's import sample files were downloaded to a session scratchpad only;
  their columns are written in SPEC.md ("Import and export").
- Nothing on `main` or other branches provides Indonesian region data, courier rates, carts, or customer accounts.
  Reusable: R2 media (`usecase/event` `src/features/event/media.ts`, `app/image.ts` for browser resize), Duitku
  (`usecase/event`, `usecase/infaqlink`, `usecase/donations`), QRIS matching (`usecase/qris-bridge`), email (`mail`
  plugin on `main`), password and attempt helpers (`src/features/auth/server.ts`).
- Local data has one product "Kaos Polos Katun" (P-30JdI, 2×2 variations) category "Atasan", and two catalogs.
- Tailwind in dev does not see classes from files created while the server runs: restart the dev server.
- zsh: in `git show "${B}:path"` keep the braces; `$B:s...` is read as a zsh modifier.
