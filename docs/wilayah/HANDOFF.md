# Wilayah handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-wilayah` on `usecase/wilayah` (from `origin/main` `2103a7d`, no
upstream set). Commits are local; nothing is pushed.

Phase 0 of [PLAN.md](PLAN.md) is done except the user's answers: project named (`wilayah`, class `WilayahDb`),
baseline green, SPEC/PLAN/HANDOFF/AGENTS.project.md written and rewritten for the static-JSON approach (user,
2026-12-12). No feature code yet.

## Next

Wait for the user's answers to the open questions at the end of [SPEC.md](SPEC.md), record them in SPEC and PLAN
(Decisions, Log), then start Phase 1 (the static-files spike).

## Good to know

- Dev server for this worktree: `bun run dev --port 5178 --strictPort` (5173–5176 are used by other worktrees).
  Local account `admin` / `Password123!@#`, created on `/setup` when local data is new.
- Source files (2026-12-12: 2,947,579 and 2,435,281 bytes):
  `https://raw.githubusercontent.com/cahyadsn/wilayah/master/db/wilayah.sql` and
  `https://raw.githubusercontent.com/cahyadsn/wilayah_kodepos/main/db/wilayah_kodepos.sql`. Pin commits in Phase 2.
- `vite dev` does not apply `public/_headers`; check CORS and caching of static files on `vite preview`.
- `scripts/release.ts` on `main` runs `vite build` directly, and `bun run deploy` runs `bun run build`; neither runs a
  project script first, which is why the generated files are committed (SPEC open question 1).
- `usecase/shopkit` is paused before its Phase 3 waiting for this project's export; tell it the URL and shape (SPEC,
  "Files", `export/districts.json`) when Phase 2 here is done.
- Donations' wilayah.id proxy, the compat target, is only in history: `git show 7171c1388:src/features/donations/wilayah.ts`.
- Rate limit pattern: `usecase/installer` `src/features/installer/relay.ts` and its `ratelimits` entry in `wrangler.jsonc`.
- zsh: in `git show "${B}:path"` keep the braces.
