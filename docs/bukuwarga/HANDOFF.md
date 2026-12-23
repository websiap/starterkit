# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-23)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. One local commit per phase, not pushed: the user asks for the push.
- Phase 7 is done: cover letters (request by a house or an officer, number at approval, A4 page, signature image) and ronda (groups, reminders, attendance, recap, the house's own nights). An approved letter keeps the letterhead, name, and signature it was approved with. Groups and members with attendance are only marked removed, so the recap stays right.
- Checks: `bun run check`, `bun run test`, and `init-project --check` pass at this commit.

## Next

1. Phase 8, step 1 of `PLAN.md`.

## What exists

- `src/features/bukuwarga/`: the whole app, one server file per area; `access.test.ts` lists every `Db` method with the roles that may call it.
- `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish. The artifact does not have the review's changes yet.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- The user wants to be asked before any skill is used.
- Phase 5 needs R2 enabled on the Cloudflare account before the first deploy.
