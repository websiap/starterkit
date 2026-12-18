# Handoff: Memokit

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-18)

- Repository and branch: worktree `/home/fadlee/Projects/websiap-starterkit-memokit` on branch `usecase/memokit` (not pushed yet).
- Current goal: Phase 0, step 2 — get user approval on `docs/memokit/SPEC.md` and resolve the 4 open questions before configuring `src/project/` and starting Phase 1.
- Uncommitted or half-done: none (initial setup + docs committed on `usecase/memokit`).
- Checks: `bun run init-project --check`, `bun run check`, and `bun run test` verified green in this worktree.

## Next

1. Review `docs/memokit/SPEC.md` with the user and confirm the 4 items under **Open questions** (layout/disabled starter plugins, default privacy mode, Workers AI + Vectorize deployment plan, and whether HTTP API keys stay in MVP).
2. Update `docs/memokit/SPEC.md` status to `approved by the user on <date>`, then finish Phase 0 (`src/project/config.ts`, `src/project/env.d.ts`, `wrangler.jsonc`, `src/project/installer.json`) and begin Phase 1.

## What exists

- `AGENTS.project.md`: project rules, Uteke reference notes, and Memokit domain terms.
- `docs/memokit/SPEC.md`: full draft specification (data model, 8 feature areas, decisions, open questions, 16 acceptance checks `TC-01`..`TC-16`).
- `docs/memokit/PLAN.md`: 5-phase build plan mapped 1:1 to `SPEC.md` and `TC-01`..`TC-16`.
- `src/durable-objects.ts`, `wrangler.jsonc`, `package.json`: initialized to Worker `memokit` and Durable Object class `MemokitDb`.

## Good to know

- Dev: `bun run dev` inside `/home/fadlee/Projects/websiap-starterkit-memokit`; local account `admin` / `Password123!@#` (create on `/setup` when local data is new).
- Hybrid search blueprint to copy from sibling branches: `origin/usecase/feedback` (`vectors.ts`, `search.ts`) and `origin/usecase/sapabot` (`kb/vectors.ts`, `kb/semantic.ts`) — both use `@cf/google/embeddinggemma-2` (256d) + Vectorize + SQLite FTS5 + RRF + `setVectorStoreDouble`.
- Decisions waiting on user: see **Open questions** in `docs/memokit/SPEC.md`.
