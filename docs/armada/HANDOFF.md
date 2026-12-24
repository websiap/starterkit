# Handoff: Armada

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-25)

- Repository and branch: `usecase/armada` in its own worktree. Nothing is pushed yet: the branch exists on this computer only.
- Current goal: phase 0 of `PLAN.md`. `SPEC.md` and `PLAN.md` are written; the user has not approved them.
- Uncommitted or half-done: none. No feature code exists.
- Checks: `bun run check` and `bun run init-project --check` pass after these documents; the full test run passed when the project was created (159db7bcc), and only documents changed since.

## Next

1. The user reads `SPEC.md`: the four open questions near its end, and what is marked "proposed, not confirmed" (listed at the end of section 14). Record the answers there, set its status line to approved, and update `PLAN.md` where an answer changes a phase.
2. The user says whether they want prototypes first (`websiap-prototype` skill). `prototypes/` still holds only the template's example page.
3. Then phase 1, step 1. No feature code before the approval.

## What exists

- The starter with the project's names (Worker `armada`, class alias, app name) and an otherwise empty `src/project/config.ts`.
- `docs/armada/`: `SPEC.md`, `PLAN.md`, `spec-interactive.html` (overview and simulator, in Indonesian). `AGENTS.project.md` has the domain terms and project rules.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new). A name with letters keeps working as a login beside phone numbers (SPEC 2).
- This repository is public. Nothing from the earlier app may be copied into it (`AGENTS.project.md`).
- Pieces to copy from other branches, with their files: SPEC 15.
- The user approved the skills websiap-spec, websiap-plan, and websiap-handoff for the documents only; ask before using others.
- Overview: open `docs/armada/spec-interactive.html` in a browser (it loads Tailwind and icons from a CDN).
