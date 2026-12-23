# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-23)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. One local commit per phase, not pushed: the user asks for the push.
- Phase 4 is done: billing by WhatsApp, the resident link with the cash, house codes and the house's own page, and a backup that restores to the same balance and arrears. Estimate for 10,000 link visits a day: at most about 10,000 rows for the visits (one setting per request that misses the Worker's 60-second copy), 1,300 rows for each rebuild after an officer's write (260,000 for 200 writes), and about 150 rows per opened house page (75,000 for 500 houses): under 7% of the Free Plan's 5M.
- Checks: `bun run check`, `bun run test`, and `init-project --check` pass at this commit.

## Next

1. Phase 5, step 1 of `PLAN.md`.

## What exists

- `src/features/bukuwarga/`: the whole app, one server file per area; `access.test.ts` lists every `Db` method with the roles that may call it.
- `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish. The artifact does not have the review's changes yet.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- The user wants to be asked before any skill is used.
- Phase 5 needs R2 enabled on the Cloudflare account before the first deploy.
