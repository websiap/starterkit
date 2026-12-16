# Handoff: Kioslink

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-16)

- Repository and branch: `usecase/kioslink` in `../websiap-starterkit-kioslink`, branched from `main` at `eede865`. Committed locally, not pushed.
- Phase 0 done: prototypes accepted by the user without changes, `home` and `notes` disabled, `FILES` R2 binding added. No feature code yet.
- Until the kios plugin exists, `/`, `/app`, and `/admin` answer 404 (nothing serves them).
- Uncommitted: none.
- Checks: `bun run init-project --check`, `bun run check`, and `bun run test` (660 passed, 7 skipped; the notes tests are skipped) pass.

## Next

1. Phase 1, first step: the `kios` plugin skeleton serving `/`, `/app` (redirect to `/admin`), and `/admin`, then migration `kios_0001_pages` (PLAN Phase 1; reuse shopkit's plugin and `invalidateStorefrontCache`).

## What exists

- `docs/kioslink/SPEC.md` (approved), `PLAN.md` (phases 0 to 9), `research/lynk-id.md` (the reference product), `prototypes/` (accepted).
- `AGENTS.project.md`: terms and project rules.
- `src/project/config.ts` (disabled plugins), `src/project/env.d.ts` (`FILES`), R2 in `wrangler.jsonc`.

## Good to know

- Prototypes: `python3 -m http.server -d docs/kioslink/prototypes 8080`; data is in the browser's `localStorage`. ego-browser could not screenshot them (the checks used page evaluation; screenshots came from `chrome-devtools-axi`).
- Reuse sources per phase are named in PLAN; read them with `git show origin/usecase/<name>:<path>`.
- Shopkit's Duitku has not had a real sandbox payment yet (its handoff); Phase 5 needs the user's Duitku sandbox account.
- R2 must be enabled on the Cloudflare account before the first deploy.
- The research used a test account on lynk.id with test data ("[Tes]" link and product); nothing there is needed by this project.
- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
