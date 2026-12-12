# Wilayah plan

Spec: [SPEC.md](SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read [HANDOFF.md](HANDOFF.md), then SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step (commits are prefixed `wilayah:`).
3. Run `bun install && bun run check && bun run test` on a clean tree before continuing; fix a red baseline first.
4. Add short notes under **Log** when a decision changes or something surprising happens.

Rules for every step:
- `check` and `test` green at the end of the step.
- New behaviour goes test-first: write the failing test, watch it fail, then implement.
- No remote deploy, secret change, or push without asking the user.
- Migrations are append-only (`wilayah_000N_*`); never edit a committed one.
- UI text and API errors in Indonesian; code, comments, docs, commits in English.
- Every import step asserts its rows written (SPEC, "Free plan budget").
- Before building a piece, look for it on `main` and other `usecase/*` branches (AGENTS.md, "Reuse before building").

## Decisions

- **One plugin** `wilayah` (prefix for tables, migrations, RPC methods). `home` and `notes` disabled; the plugin
  serves `/`, `/app` (→ `/admin`), and `/admin`.
- **Storage in chunks** (one row per kabupaten/kota, search shard, postal shard, plus root and export), not one row per
  region: a release costs about 1,200 rows written instead of several days of the Free quota.
- **Public API** = the plugin's `serverApi` `/api/v1` with `cors: true` (as `usecase/sheetapi`); GET only.
- **Import** = the admin page slices files into ≤256 KiB text pieces at line boundaries; the DO parses each piece,
  builds per provinsi, finishes, then an admin activates. Activation is one write that flips the pointer.
- **Cache** = ETag/Cache-Control, Worker memory + Cache API keyed by release id (pattern of donations' `wilayah.ts`,
  commit `7171c1388`), DO memory of chunks.
- **Rate limit** = Workers Rate Limiting binding as `usecase/installer`'s `relay.ts` (pending open question 2).
- **Data source** = cahyadsn `wilayah` + `wilayah_kodepos` SQL files (MIT), uploaded per release; never bundled.

## Steps

### 0. Preparation
- [x] Worktree `../websiap-starterkit-wilayah` on `usecase/wilayah` from `origin/main` (`2103a7d`);
      `bun run init-project wilayah --app-name Wilayah` (class `WilayahDb`); `init-project --check` OK.
- [x] Baseline `bun run check` and `bun run test` green (63 files, 608 passed, 1 skipped).
- [x] Source files checked (counts in SPEC, "Source data"); reuse survey (SPEC, "Rate limit", "Caching", "Users").
- [x] SPEC.md, PLAN.md, HANDOFF.md, AGENTS.project.md written; first commit.
- [ ] User answers the open questions in SPEC.md.

### 1. Foundations
- [ ] `src/project/config.ts`: disable `home` and `notes`; nav for the wilayah pages.
- [ ] Plugin skeleton `src/features/wilayah/` (`plugin.ts`, `contract.ts`, `server.ts`, `client.ts`), migration
      `wilayah_0001_init` (releases, chunks, imports, staging in `rowlessTables`); `/` placeholder, `/app` → `/admin`,
      `/admin` placeholder.
- [ ] `serverApi` `/api/v1` with CORS; `GET /api/v1/version` answering `503` without a release. Test that a route can
      replace the starter's `Cache-Control: no-store` and set `ETag`, and that `OPTIONS`/CORS work.
- [ ] `scripts/wilayah-data.ts` (or a `bun run wilayah:data` script) that downloads both source files into a gitignored
      `data/wilayah/` folder; a test helper that loads them when present, skips otherwise (per open question 7).
- [ ] Rate Limiting binding `WILAYAH_LIMIT` in `wrangler.jsonc` and `src/project/env.d.ts`, middleware per IP with a
      test (binding mocked); fallback per open question 2.
- [ ] (If approved) measure DO CPU of a large step on a short-lived deployed Worker.

### 2. Import
- [ ] `parse.ts`: pure tuple parser for both SQL files (header meta, quoting, doubled quotes, line numbers on error).
      Unit tests first, including a full-file parse matching the SPEC counts.
- [ ] Start, piece, build-per-provinsi, finish RPC methods (`write(...)`), with staging and chunk writers; rows-written
      assertions; same-content import → `discarded`; broken input errors (SPEC acceptance 7–9).
- [ ] Activate, retire, delete-oldest; releases list (acceptance 8).
- [ ] Admin pages `/admin/wilayah/impor` (slicing, progress, resume, discard, history) and `/admin/wilayah/rilis`;
      `/admin` dashboard. Checked in the browser with the real files.

### 3. Read API
- [ ] DO chunk memory (LRU, keyed by release); `provinces`, `regions/{code}`, `regions/{code}/children`
      (acceptance 3–4).
- [ ] Search with shards and ranking (acceptance 2).
- [ ] `postal-codes/{kodepos}` (acceptance 3).
- [ ] `export/districts` (acceptance 1) and the wilayah.id-compatible routes (acceptance 5).
- [ ] Worker cache layers, ETag/304, active-release memo (acceptance 6).

### 4. Public pages
- [ ] `/` with search form and `/cari`, `/dokumentasi` with live examples and "Coba" forms, `/atribusi` and
      `/atribusi.txt`, footer credit; 360 px check in the browser (acceptance 11).

### 5. Wrap-up
- [ ] README section for the project (it is a shared file), `src/project/installer.json` if the user wants a catalog
      release, HANDOFF for shopkit Phase 3 (export URL and shape).

### Later (pick with the user)
- Typo-tolerant search; village-level export; the JSON kodepos form; cahyadsn's `pulau`/`luas`/`penduduk` tables;
  MCP tools (`wilayah.search`); request analytics; a diff of codes between releases.

## Log

- 2026-12-12: Project set up. Free plan limits read from Cloudflare docs: DO SQLite 100,000 rows written and
  5 million rows read per day, Worker CPU 10 ms; DO CPU per plan not stated. These drove the chunk storage and the
  stepwise import. Source files downloaded and counted: 38 / 514 / 7,285 / 83,762, 10,632 distinct postal codes,
  11,580 kecamatan–postal pairs. Donations' wilayah.id proxy is in history only (`7171c1388`, removed in `ae8477374`);
  its shape is kept as the compat target. `main` has no per-IP rate limit for public routes; `usecase/installer` has
  the binding pattern.
