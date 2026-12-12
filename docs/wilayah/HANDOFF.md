# Wilayah handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-wilayah` on `usecase/wilayah` (from `origin/main` `2103a7d`, no
upstream set). Commits are local; nothing is pushed.

Phases 0, 1, and 2 of [PLAN.md](PLAN.md) are done. The static API exists: `public/api/v1/` holds 11,142 generated
files (version `20260213-2cd4808e`) built by `bun run wilayah:build` from the sources pinned in
`scripts/wilayah/sources.json`. Code: `src/features/wilayah/` `parse.ts`, `contract.ts`, `generate.ts` (pure, tested),
`plugin.ts` (only `serverApi` `/api/v1` so far), `scripts/wilayah/data.ts` and `build.ts`. `check` and `test` are
green (67 files, 638 passed, 1 skipped).

## Next

Phase 3, step 1: the plugin's file reader over `env.ASSETS` (injectable, since the Vitest pool has no asset layer)
with an isolate LRU, then search (SPEC, "Search"), detail, postal lookup, headers and cache, rate limit.

## Good to know

- Dev server for this worktree: `bun run dev --port 5178 --strictPort` (5173–5176 are used by other worktrees).
  Local account `admin` / `Password123!@#`, created on `/setup` when local data is new.
- Never hand-edit `public/api/v1/`: change the generator, run `bun run wilayah:data && bun run wilayah:build`, commit.
  `full-data.test.ts` regenerates and compares when `data/wilayah/` exists; without it (CI) that test skips.
- `vite dev` ignores `public/_headers`; check CORS and caching of static files with
  `bun run build && bunx vite preview --port 5178 --strictPort`. On preview, `OPTIONS` is answered by Vite itself.
- The Vitest pool has no asset layer and no `env.ASSETS`: Worker endpoints take a file reader; tests inject one
  (e.g. built by `generate()` from a fixture, as in `generate.test.ts`).
- `scripts/release.ts` on `main` runs `vite build` directly and `bun run deploy` runs `bun run build`; neither runs a
  project script first, which is why the generated files are committed. The release zip is 6.2 MB.
- The web installer may not send `_headers` (PLAN Log, Phase 1); check before a catalog release.
- `usecase/shopkit` waits for this project's export: `GET /api/v1/export/districts.json` (shape in SPEC, "Files"),
  with `version.json` for the data version. Tell its session; do not edit that branch from here.
- Donations' wilayah.id proxy, the compat target, is only in history: `git show 7171c1388:src/features/donations/wilayah.ts`.
- Rate limit pattern: `usecase/installer` `src/features/installer/relay.ts` and its `ratelimits` entry in `wrangler.jsonc`.
- zsh: in `git show "${B}:path"` keep the braces.
