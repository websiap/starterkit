# Wilayah handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-wilayah` on `usecase/wilayah` (from `origin/main` `2103a7d`, no
upstream set). Commits are local; nothing is pushed.

Phase 0 of [PLAN.md](PLAN.md) is done except the user's answers: project named (`wilayah`, class `WilayahDb`),
baseline green, SPEC/PLAN/HANDOFF/AGENTS.project.md written. No feature code yet.

## Next

Wait for the user's answers to the open questions at the end of [SPEC.md](SPEC.md), record them in SPEC and PLAN
(Decisions, Log), then start Phase 1.

## Good to know

- Dev server for this worktree: `bun run dev --port 5178 --strictPort` (5173–5176 are used by other worktrees).
  Local account `admin` / `Password123!@#`, created on `/setup` when local data is new.
- The source files are not in git. Download them (2026-12-12 they were 2,947,579 and 2,435,281 bytes):
  `https://raw.githubusercontent.com/cahyadsn/wilayah/master/db/wilayah.sql` and
  `https://raw.githubusercontent.com/cahyadsn/wilayah_kodepos/main/db/wilayah_kodepos.sql`.
- `usecase/shopkit` is paused before its Phase 3 waiting for this project's export endpoint; tell it the URL and shape
  (SPEC, "Export for sync") when Phase 3 here is done.
- Donations' wilayah.id proxy, the compat target, is only in history: `git show 7171c1388:src/features/donations/wilayah.ts`.
- Rate limit pattern: `usecase/installer` `src/features/installer/relay.ts` and its `ratelimits` entry in `wrangler.jsonc`.
- zsh: in `git show "${B}:path"` keep the braces.
