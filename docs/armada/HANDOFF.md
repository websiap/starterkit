# Handoff: Armada

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/armada` in its own worktree. Nothing is pushed yet: the branch exists on this computer only.
- Current goal: phase 1 of `PLAN.md`. The user approved `SPEC.md` on 2026-12-25 and skipped prototypes.
- Uncommitted or half-done: none. No feature code exists.
- Checks: `bun run check` and `bun run init-project --check` pass after these documents; the full test run passed when the project was created (159db7bcc), and only documents changed since.

## Next

1. Phase 1, step 1 of `PLAN.md`. The user asked for phases 1 to 6 in order; stop after phase 6, or earlier when something needs the user or the starter.
2. In phase 3 at the latest: prove with a test that the plugin's `afterWrite` runs after the starter's `updateUser`, inside the write lock. If it does not, stop and ask.

## What exists

- The starter with the project's names (Worker `armada`, class alias, app name) and an otherwise empty `src/project/config.ts`.
- `docs/armada/`: `SPEC.md`, `PLAN.md`, `spec-interactive.html` (overview and simulator, in Indonesian). `AGENTS.project.md` has the domain terms and project rules.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new). A name with letters keeps working as a login beside phone numbers (SPEC 2).
- This repository is public. Nothing from the earlier app may be copied into it (`AGENTS.project.md`).
- Pieces to copy from other branches, with their files: SPEC 15.
- Dev port for this project: 5310 (`bun run dev --port 5310`); other projects run on the same computer.
- Overview: open `docs/armada/spec-interactive.html` in a browser (it loads Tailwind and icons from a CDN).
