# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-23)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. One local commit per phase, not pushed: the user asks for the push.
- Phase 3 is done: cash entries, categories, opening balance, monthly report (page, WhatsApp text, print, XLSX), closing and reopening. The nine findings of the review of phase 2 are fixed. The XLSX writer is our own (app/xlsx-write.ts, on fflate) instead of the one donations loads from esm.sh. Lists of payments and entries show one month at a time to save rows.
- Checks: `bun run check`, `bun run test`, and `init-project --check` pass at this commit.

## Next

1. Phase 4, step 1 of `PLAN.md`.

## What exists

- `src/features/bukuwarga/`: the whole app, one server file per area; `access.test.ts` lists every `Db` method with the roles that may call it.
- `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish. The artifact does not have the review's changes yet.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- The user wants to be asked before any skill is used.
- Phase 5 needs R2 enabled on the Cloudflare account before the first deploy.
