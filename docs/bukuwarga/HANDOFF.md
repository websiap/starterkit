# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-23)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. One local commit per phase, not pushed: the user asks for the push.
- Phase 5 is done: private photos in R2 (binding PRIVATE_FILES), transfer proofs from the house page to a payment, photos of cash entries, and the backup's note about photos. Photos nothing refers to are removed at once, or by a daily look at the days before when the Worker stopped halfway. The five small findings of the review of phases 3 and 4 are fixed.
- Checks: `bun run check`, `bun run test`, and `init-project --check` pass at this commit.

## Next

1. Phase 6, step 1 of `PLAN.md`.

## What exists

- `src/features/bukuwarga/`: the whole app, one server file per area; `access.test.ts` lists every `Db` method with the roles that may call it.
- `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish. The artifact does not have the review's changes yet.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- The user wants to be asked before any skill is used.
- Phase 5 needs R2 enabled on the Cloudflare account before the first deploy.
