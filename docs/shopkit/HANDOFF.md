# Shopkit handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-shopkit` on `usecase/shopkit`. Commits are local; nothing is
pushed.

Phases 0 and 1 of [PLAN.md](PLAN.md) are done: project named (`shopkit`, class `ShopkitDb`), spec and plan, plugin
`src/features/shopkit/` with Pengaturan > General (`/admin/settings/general`), the order-number generator
(`invoice.ts`, `general.ts` `nextInvoiceNumber`), R2 image upload and serving (`media.ts`, `/media/:key`), storefront
placeholder at `/`, Home with a setup checklist at `/admin`. `check` and `test` are green (598 passed, 7 skipped).

## Next

Phase 2 (Products), starting with `pricing.ts` test-first (SPEC acceptance 1).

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
- zsh: in `git show "${B}:path"` keep the braces; `$B:s...` is read as a zsh modifier.
