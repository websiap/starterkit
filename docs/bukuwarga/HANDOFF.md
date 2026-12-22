# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-23)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. Pushed.
- Current goal: phase 0, step 4 of `PLAN.md` (the plugin skeleton); the reviewed plan is agreed.
- The review of SPEC and PLAN is worked into the documents (decisions 15 to 26, TC-26 to TC-30).
- Checks: `init-project --check`, `check`, and `test` passed when the branch was made; only documents changed since.

## Next

1. Phase 0, step 4, then phase 1 (`websiap-add-plugin`), when the user says to start.
2. No separate prototype for now: the mockups in `spec-interactive.html` cover the main screens.

## What exists

- The starter, unchanged. No BukuWarga code yet.
- `PLAN.md`: nine phases (0 to 8), then the release. `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish. The artifact does not have the review's changes yet.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- The user wants to be asked before any skill is used.
- Phase 5 needs R2 enabled on the Cloudflare account before the first deploy.
