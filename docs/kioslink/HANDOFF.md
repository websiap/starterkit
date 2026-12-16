# Handoff: Kioslink

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-16)

- Repository and branch: `usecase/kioslink` in `../websiap-starterkit-kioslink`, branched from `main` at `eede865`. Committed locally, not pushed.
- Current goal: PLAN Phase 0, prototype review by the user. SPEC approved (2026-12-16). No feature code yet.
- Uncommitted: none. Prototypes committed locally, not pushed; the user has not reported a review yet.
- Checks: `bun run init-project --check`, `bun run check`, and `bun run test` (683 passed, 1 skipped) pass.

## Next

1. Apply the user's review of the prototypes (SPEC first when a rule changes).
2. Finish Phase 0: disable `home` and `notes`, add the `FILES` R2 binding.
3. Phase 1: the `kios` plugin with pages, blocks, and storefront.

## What exists

- `docs/kioslink/SPEC.md` (approved), `PLAN.md` (phases 0 to 9), `research/lynk-id.md` (the reference product).
- `AGENTS.project.md`: terms and project rules.
- Code is the starter only.

## Good to know

- Prototypes: `python3 -m http.server -d docs/kioslink/prototypes 8080`; data is in the browser's `localStorage`. ego-browser could not screenshot them (the checks used page evaluation; screenshots came from `chrome-devtools-axi`).
- Reuse sources per phase are named in PLAN; read them with `git show origin/usecase/<name>:<path>`.
- Shopkit's Duitku has not had a real sandbox payment yet (its handoff); Phase 5 needs the user's Duitku sandbox account.
- R2 must be enabled on the Cloudflare account before the first deploy.
- The research used a test account on lynk.id with test data ("[Tes]" link and product); nothing there is needed by this project.
- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
