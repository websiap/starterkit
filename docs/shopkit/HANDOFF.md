# Shopkit handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-shopkit` on `usecase/shopkit` (from `main` at `2103a7da9`).
Nothing is committed or pushed yet. Uncommitted: `bun run init-project shopkit --app-name Shopkit` (wrangler.jsonc,
package.json, src/durable-objects.ts, src/project/config.ts) and the docs (`docs/shopkit/`, `AGENTS.project.md`).

Step 0 of [PLAN.md](PLAN.md): docs written and the user's decisions recorded. No code yet.

## Next

1. Baseline `bun run check && bun run test`, first commit (`shopkit: project setup and spec`) once the user agrees.
2. Phase 1 (Foundations).

## Decisions from the user (2026-12-12)

Manual courier rates first (no provider API), bank transfer only (no gateway), physical products only (no digital
delivery yet), every staff admin has full access.

## Good to know

- Berdu trial store used for research: berkah.berdu.pw (the user's trial login; dummy data was created there, listed
  at the end of `research/berdu-notes.md`). Berdu's import sample files were downloaded to the session scratchpad
  only; their columns are written in SPEC.md ("Import and export").
- Nothing on `main` or other branches provides Indonesian region data, courier rates, carts, or customer accounts.
  Reusable: R2 media (`usecase/event` `src/features/event/media.ts`), Duitku (`usecase/event`, `usecase/infaqlink`,
  `usecase/donations`), QRIS matching (`usecase/qris-bridge`), email (`mail` plugin on `main`), password and attempt
  helpers (`src/features/auth/server.ts`).
- Local dev account: `admin` / `Password123!@#` (create on `/setup` when local data is new).
