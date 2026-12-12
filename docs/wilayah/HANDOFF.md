# Wilayah handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-wilayah` on `usecase/wilayah` (from `origin/main` `2103a7d`, no
upstream set). Commits are local; nothing is pushed.

Phases 0 and 1 of [PLAN.md](PLAN.md) are done. The user accepted every proposal in SPEC (2026-12-12): static JSON
API, generated files committed, English paths, Rate Limiting binding at 120/min per IP, custom subdomain; typo-tolerant
search later. Phase 1 proved the hosting: `public/_headers` (kept), the `ASSETS` binding (kept, typed in
`src/project/env.d.ts`), and the plugin `wilayah` with only its `serverApi` (`src/features/wilayah/plugin.ts`,
`api.test.ts`). `check` and `test` are green (64 files, 610 passed, 1 skipped). No region data yet.

## Next

Phase 2, step 1: `scripts/wilayah-sources.json` with pinned commits of cahyadsn/wilayah and
cahyadsn/wilayah_kodepos, and `bun run wilayah:data` downloading into a gitignored `data/wilayah/`. Then the parser,
test-first.

## Good to know

- Dev server for this worktree: `bun run dev --port 5178 --strictPort` (5173–5176 are used by other worktrees).
  Local account `admin` / `Password123!@#`, created on `/setup` when local data is new.
- `vite dev` ignores `public/_headers`; check CORS and caching of static files with
  `bun run build && bunx vite preview --port 5178 --strictPort`. On preview, `OPTIONS` is answered by Vite itself.
- The Vitest pool has no asset layer and no `env.ASSETS`: Worker endpoints take a file reader; tests inject one.
- Source files (2026-12-12: 2,947,579 and 2,435,281 bytes):
  `https://raw.githubusercontent.com/cahyadsn/wilayah/master/db/wilayah.sql` and
  `https://raw.githubusercontent.com/cahyadsn/wilayah_kodepos/main/db/wilayah_kodepos.sql`.
- `scripts/release.ts` on `main` runs `vite build` directly and `bun run deploy` runs `bun run build`; neither runs a
  project script first, which is why the generated files are committed.
- The web installer may not send `_headers` (PLAN Log, Phase 1); check before a catalog release.
- `usecase/shopkit` is paused before its Phase 3 waiting for this project's export; tell it the URL and shape (SPEC,
  "Files", `export/districts.json`) when Phase 2 here is done.
- Donations' wilayah.id proxy, the compat target, is only in history: `git show 7171c1388:src/features/donations/wilayah.ts`.
- Rate limit pattern: `usecase/installer` `src/features/installer/relay.ts` and its `ratelimits` entry in `wrangler.jsonc`.
- zsh: in `git show "${B}:path"` keep the braces.
