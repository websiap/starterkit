# Handoff: Kioslink

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-16)

- Repository and branch: `usecase/kioslink` in `../websiap-starterkit-kioslink`, branched from `main` at `eede865`. Committed locally, not pushed.
- Phases 0 and 1 done (PLAN): the creator builds pages of blocks on `/admin/halaman` and visitors see them at `/` and `/h/:slug`.
- Uncommitted: none.
- Checks: `bun run init-project --check`, `bun run check`, and `bun run test` (704 passed, 7 skipped) pass. Browser-checked with ego-browser at desktop width and 360 px.

## Next

1. Phase 2, Tampilan (SPEC 6): `/admin/tampilan` for the profile (avatar, banner, name, about, social links with their own icons) and the theme (presets, background, buttons, font), filling the CSS variables of `site/store.css` and the social block. TC-23.

## What exists

- `docs/kioslink/SPEC.md` (approved), `PLAN.md` (phases 0 to 9), `research/lynk-id.md` (the reference product), `prototypes/` (accepted).
- `AGENTS.project.md`: terms and project rules.
- `src/project/config.ts` (disabled `home`, `notes`), `src/project/env.d.ts` (`FILES`), `src/project/filters.ts` (admins land on `/admin`), R2 in `wrangler.jsonc`.
- `src/features/kios/`:
  - Durable Object: `plugin.ts` (RPC `kios*`, `afterWrite` clears the storefront cache), `migrations.ts`, `server.ts` (profile), `pages.ts` (pages and blocks), `storefront.ts`, `cache.ts`.
  - Rules: `contract.ts` (types, limits, messages), `blocks.ts`, `sanitize.ts`, `block-input.ts`.
  - Worker: `http.ts` (route helpers; deletes unused images, clears `public-cache.ts`), `media.ts`, routes under `routes/api/admin/kios/` (`media`, `halaman`, `halaman/:id`, `halaman/:id/urutan`, `blok`, `blok/:id`, `blok/:id/aksi`), public `/`, `/h/:slug`, `/media/:key`.
  - Storefront: `site/Storefront.tsx`, `site/render.tsx`, `site/store.css`.
  - Admin: `admin/Halaman.tsx`, `BlockForm.tsx`, `ImageField.tsx`, `labels.ts`, `Beranda.tsx`, `AppHome.tsx`; `app/image.ts` (compress and upload).
  - Tests: `kios`, `blocks`, `sanitize`, `media`, `halaman` (`*.test.ts`).

## Good to know

- Prototypes: `python3 -m http.server -d docs/kioslink/prototypes 8080`; data is in the browser's `localStorage`.
- Browser checks: the user prefers ego-browser (`ego-browser skill` for its guide). For 360 px, call `Emulation.setDeviceMetricsOverride` after `goto`, not before (a navigation drops it). A YouTube iframe looks black until scrolled into view (lazy loading).
- Tests that change SQL directly must call `invalidateStorefront(sql)` and `forgetStorefront()`, or the storefront shows cached data.
- Reuse sources per phase are named in PLAN; read them with `git show origin/usecase/<name>:<path>`.
- Shopkit's Duitku has not had a real sandbox payment yet (its handoff); Phase 5 needs the user's Duitku sandbox account.
- R2 must be enabled on the Cloudflare account before the first deploy.
- The research used a test account on lynk.id with test data ("[Tes]" link and product); nothing there is needed by this project.
- Dev: `bun run dev` (other worktrees' servers use 5173 and 5174; this session ran `bun run dev --port 5180 --strictPort`); local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
