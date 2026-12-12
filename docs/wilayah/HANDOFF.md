# Wilayah handoff

## Status

Worktree `/Users/fadlee/Projects/websiap-starterkit-wilayah` on `usecase/wilayah` (from `origin/main` `2103a7d`,
tracking `origin/usecase/wilayah`). Pushed; released `wilayah/v0.1.0` (installed at https://wilayah.websiap.my.id/) and `wilayah/v0.2.0` on 2026-12-12.

Phases 0–9 of [PLAN.md](PLAN.md) are done. The API works end to end: static files under `public/api/v1/` (11,543,
version `20260213-2cd4808e`, built by `bun run wilayah:build`) and Worker endpoints in the plugin `wilayah`
(`/api/v1/search`, `/api/v1/regions/{code}`, `/api/v1/postal-codes/{kodepos}`, and the public MCP `POST /api/v1/mcp`) with ETag/304, Cache API, CORS, and a
120/min per-IP limit (`WILAYAH_LIMIT`). Public pages `/`, `/cari`, `/dokumentasi` (with "Coba" via `/coba`),
`/atribusi`, `/atribusi.txt`; `/admin` shows the data version; `home` and `notes` are disabled. `check` and `test`
are green (67 files, 639 passed, 9 skipped by design: see PLAN Log, Phase 4).

## Next

`wilayah/v0.3.0` (`96dc6f4`: data changelog and `wilayah:update`, no "Masuk" link, village export per provinsi,
public MCP at `/api/v1/mcp`) is released and in the catalog. The user upgrades https://wilayah.websiap.my.id/ from
the installer's Perbarui tab (manifest of about 11,570 files goes through the large-JSON relay); then check
`/api/version` says 0.3.0, `/perubahan`, `/api/v1/changes.json`, `/api/v1/export/villages/35.json` (CORS and
caching headers), the MCP endpoint with curl (initialize, tools/list, a search), and then a real client (Claude).

## Good to know

- Dev server for this worktree: `bun run dev --port 5178 --strictPort` (5173–5176 are used by other worktrees).
  Local account `admin` / `Password123!@#` exists in this worktree's local data (created 2026-12-12).
- Never hand-edit `public/api/v1/`: change the generator, run `bun run wilayah:data && bun run wilayah:build`, commit.
  A data update: `bun run wilayah:update`, `bun run wilayah:build`, commit `public/api/v1/` with the new entry in
  `scripts/wilayah/changelog/` (never edit or delete an entry: it is the published history).
  `full-data.test.ts` regenerates and compares when `data/wilayah/` exists; without it (CI) that test skips.
- After a change to search, run `bun scripts/wilayah/bench.ts`; the worst warm case is about 6 ms (Free: 10 ms CPU).
- `vite dev` ignores `public/_headers`; check CORS and caching of static files with
  `bun run build && bunx vite preview --port 5178 --strictPort`. On preview, `OPTIONS` is answered by Vite itself.
- The Vitest pool has no asset layer and no `env.ASSETS`: tests call `useFileReader` (`files.ts`) with files from
  `generate(input())` (`fixture.ts`), and reset it after each test.
- Browser checks: chrome-devtools-axi with `CHROME_DEVTOOLS_AXI_SESSION=wilayah`; see PLAN Log, Phase 4, for the
  360 px workaround.
- Starter quirk: `/api` responses get `Cache-Control: no-store` on the context; set headers with `c.header` to win.
- `scripts/release.ts` on `main` runs `vite build` directly and `bun run deploy` runs `bun run build`; neither runs a
  project script first, which is why the generated files are committed. The release zip is 6.2 MB.
- The web installer supports `ratelimits` and `_headers` only from `usecase/installer`'s commit of 2026-12-12 on (PLAN Log).
- `usecase/shopkit` waits for this project's export: `GET /api/v1/export/districts.json` (shape in SPEC, "Files"),
  with `version.json` for the data version. Tell its session; do not edit that branch from here.
- Donations' wilayah.id proxy, the compat target, is only in history: `git show 7171c1388:src/features/donations/wilayah.ts`.
- zsh: quote paths with brackets (`"routes/api/v1/regions/[code].ts"`); in `git show "${B}:path"` keep the braces.
