# Wilayah handoff

## Where the work stands (2026-12-31)

Branch `usecase/wilayah`, in its own worktree `../websiap-starterkit-wilayah`. The latest tag is `wilayah/v0.5.1`.
The branch includes the newest starter (`main` `38c03d5139`). **0.5.2 is prepared on this branch, committed locally,
not pushed and not tagged**: `src/features/wilayah/upgrade.test.ts` (upgrade test from `wilayah/v0.5.1` to 0.5.2
covering `mcp_0004_token_names` and every data-keeping table), and the `## 0.5.2` notes in
`src/project/release-notes.md`. Nothing is half-done. `bun run check`, `bun run init-project --check`, and
`bun run test --maxWorkers=2` pass.

## Next

1. Review the release notes, then push and tag `wilayah/v0.5.2` (skill `websiap-release`), only when asked.
   It adds the starter migration `mcp_0004_token_names` (`mcp_grants.name`), so an install cannot go back to 0.5.1.
2. The installer's page draft (`docs/installer/content/wilayah.md` on `usecase/installer`) is updated by somebody else.
3. After an upgrade of https://wilayah.websiap.my.id/ (last known at 0.4.0): check `/api/v1/stats.json`,
   `/api/v1/regions/35.78`, `/perubahan` ("552 provinsi dan kabupaten/kota kini punya data luas dan penduduk"), `/atribusi` (BIG).
4. After that: islands (PLAN "Later"), and whether our `wilayah.sql` is already Kepmendagri 2430 in content.

## What exists

Phases 0-11 of [PLAN.md](PLAN.md) are done. Static files under `public/api/v1/` (11,545, version
`20260213-b594e983`) and Worker endpoints in the plugin `wilayah` (`/api/v1/search`, `/api/v1/regions/{code}`,
`/api/v1/postal-codes/{kodepos}`, the public MCP `POST /api/v1/mcp`, `GET /api/v1/openapi.json`) with ETag/304, Cache
API, CORS, and a 120/min per-IP limit (`WILAYAH_LIMIT`). Public pages `/`, `/cari`, `/dokumentasi` (with "Coba" via
`/coba`), `/perubahan`, `/atribusi`, `/atribusi.txt`; `/admin` shows the data version; `home` and `notes` are disabled.

## Good to know

- Dev server for this worktree: `bun run dev --port 5178 --strictPort` (5173–5176 are used by other worktrees).
  Local account `admin` / `Password123!@#`; create it on `/setup` in a new worktree.
- Tests that build their own regions pass `NO_STATS` (`fixture.ts`): the fixture's area and population name its codes.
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
- A new public field or route: describe it in `openapi.ts` (zod) or `openapi.test.ts` fails.
- Starter quirk: `/api` responses get `Cache-Control: no-store` on the context; set headers with `c.header` to win.
- `scripts/release.ts` on `main` runs `vite build` directly and `bun run deploy` runs `bun run build`; neither runs a
  project script first, which is why the generated files are committed. The release zip is 6.2 MB.
- The web installer supports `ratelimits` and `_headers` only from `usecase/installer`'s commit of 2026-12-12 on (PLAN Log).
- `usecase/shopkit` waits for this project's export: `GET /api/v1/export/districts.json` (shape in SPEC, "Files"),
  with `version.json` for the data version. Tell its session; do not edit that branch from here.
- Donations' wilayah.id proxy, the compat target, is only in history: `git show 7171c1388:src/features/donations/wilayah.ts`.
- zsh: quote paths with brackets (`"routes/api/v1/regions/[code].ts"`); in `git show "${B}:path"` keep the braces.
- Pages of the SPA are tested without a browser in `admin.test.ts` (`react-dom/server`, `useEffect` spied so redirects
  run). `vi.mock` does not work in the Vitest pool.
