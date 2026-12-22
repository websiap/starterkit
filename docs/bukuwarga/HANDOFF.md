# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-23)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. Not pushed.
- Current goal: phase 0, step 4 of `PLAN.md` (the plugin skeleton), once the user approves the plan.
- Uncommitted or half-done: none.
- Checks: `init-project --check`, `check`, and `test` passed when the branch was made; only documents changed since.

## Next

1. The user's approval of `PLAN.md`, then phase 0, step 4 and phase 1 (`websiap-add-plugin`).
2. No separate prototype for now: the mockups in `spec-interactive.html` cover the main screens.

## What exists

- The starter, unchanged. No BukuWarga code yet.
- `PLAN.md`: nine phases (0 to 8), then the release. `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- The user wants to be asked before any skill is used.
- Phase 5 needs R2 enabled on the Cloudflare account before the first deploy.
