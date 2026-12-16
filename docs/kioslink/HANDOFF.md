# Handoff: Kioslink

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-16)

- Repository and branch: `usecase/kioslink` in `../websiap-starterkit-kioslink`, branched from `main` at `eede865`. Committed locally, not pushed.
- Phase 0 done. Phase 1: the `kios` plugin skeleton and migration `kios_0001_pages` are done (PLAN). `/` shows only the profile name (or the site title) and about; blocks come with the storefront step.
- Uncommitted: none.
- Checks: `bun run init-project --check`, `bun run check`, and `bun run test` (665 passed, 7 skipped) pass. Browser-checked `/`, `/app`, `/admin` at 1200 px and 360 px.

## Next

1. Phase 1: rules for the five basic blocks (`blocks.ts`, pure, with messages from SPEC 5) and the HTML sanitiser (HTMLRewriter), with TC-03 and TC-04 tests. Then image upload to R2, `/admin/halaman`, and the storefront (PLAN Phase 1).

## What exists

- `docs/kioslink/SPEC.md` (approved), `PLAN.md` (phases 0 to 9), `research/lynk-id.md` (the reference product), `prototypes/` (accepted).
- `AGENTS.project.md`: terms and project rules.
- `src/project/config.ts` (disabled `home`, `notes`), `src/project/env.d.ts` (`FILES`), `src/project/filters.ts` (admins land on `/admin`), R2 in `wrangler.jsonc`.
- `src/features/kios/`: `plugin.ts` (`kiosGetProfile`), `migrations.ts`, `server.ts`, `client.ts` (nav: Beranda), `admin/AppHome.tsx`, `admin/Beranda.tsx`, public `/`, `kios.test.ts`.

## Good to know

- Prototypes: `python3 -m http.server -d docs/kioslink/prototypes 8080`; data is in the browser's `localStorage`. use `chrome-devtools-axi` for browser checks; its refs change after every action, so take a fresh snapshot before each `fill` or `click`, and use `emulate --viewport 360x740x2,mobile,touch` for 360 px (`resize` stops at 500).
- Reuse sources per phase are named in PLAN; read them with `git show origin/usecase/<name>:<path>`.
- Shopkit's Duitku has not had a real sandbox payment yet (its handoff); Phase 5 needs the user's Duitku sandbox account.
- R2 must be enabled on the Cloudflare account before the first deploy.
- The research used a test account on lynk.id with test data ("[Tes]" link and product); nothing there is needed by this project.
- Dev: `bun run dev` (other worktrees' servers use 5173 and 5174; this session ran `bun run dev --port 5180 --strictPort`); local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
