# Wilayah spec

A public, read-only API of Indonesia's administrative regions (provinsi → kabupaten/kota → kecamatan →
desa/kelurahan) with postal codes, in the spirit of wilayah.id, built on this starter. **The API is static JSON**:
a build script turns cahyadsn's source files into files under `public/api/v1/`, served as Workers static assets.
Only search and two convenience lookups run in the Worker, and they read the same static files.

Phases and progress: [PLAN.md](PLAN.md). Where things stand: [HANDOFF.md](HANDOFF.md).

## Goals

1. Anyone can read the regions over HTTP without an account: the children of a code, a code with its parents, a
   cross-level name search, postal codes, and a reverse postal-code lookup. CORS is open; nothing writes.
2. The list files have wilayah.id's layout and shape (`provinces.json`, `regencies/{code}.json`, …, answering
   `{ "data": [{ "code", "name" }] }`), so a wilayah.id client switches by changing its base URL.
3. `usecase/shopkit` syncs a kecamatan-level copy with postal codes from one export file and knows when the data
   changed (version file, ETag).
4. Runs on the Cloudflare Free plan without touching the Durable Object for region data: static files are free and
   unlimited; the few Worker endpoints are cached and rate-limited.
5. Credits the data source as its MIT license requires.

## Non-goals (for now)

Uploading data in the admin (a data update is a build and a deploy, below), writing regions through the API,
coordinates or boundaries, islands, area and population (cahyadsn's `wilayah_pulau`, `wilayah_luas`,
`wilayah_penduduk`: later files from the same build), API keys or per-client quotas, mapping codes between data
versions, any personal data.

## Users

| User | What they need |
|---|---|
| `usecase/shopkit` (online store) | A sync button in its admin pulls every provinsi, kabupaten/kota, and kecamatan with their postal codes (about 7,800 regions) into its own tables; checkout searches and computes shipping on that copy and never calls this API. It reads `export/districts.json` with `If-None-Match`; `304` means nothing changed. |
| `usecase/donations` | It had a cached Worker proxy to wilayah.id (`src/features/donations/wilayah.ts`, commit `7171c1388`: `GET {base}/provinces.json`, `{base}/regencies/{code}.json`, `{base}/districts/{code}.json`, `{base}/villages/{code}.json`, parsing `data[].code`/`name`). It is no longer on the branch tip (removed in `ae8477374`), but the shape is the target: with base `https://<host>/api/v1` the same parser works, and since our files send CORS headers, a browser may call them directly. This branch never edits donations. |
| `usecase/silsilah` | A free-text address today; a later user of search. Nothing specific planned. |
| Developers in general | Documentation with examples and a way to try each call. |
| The maintainer | One command to rebuild the files from a new source release, with checks and a summary of what changed. |

## Source data

| File | Content | Size |
|---|---|---|
| github.com/cahyadsn/wilayah `db/wilayah.sql` (MIT, © 2017-2025 Cahya DSN) | `wilayah(kode, nama)`: 38 `INSERT INTO wilayah (kode, nama) VALUES` statements, one per provinsi, one `('kode','nama'),` tuple per line, quotes doubled inside names (`'Pasi Kuala Ba''u'`). The header comment has `note : Data Kode Wilayah sesuai Kepmendagri No 300.2.2-2138 Tahun 2025` and `last edit: 2026-02-13 16:45:21`. | 2,947,579 bytes |
| github.com/cahyadsn/wilayah_kodepos `db/wilayah_kodepos.sql` (MIT, © 2024 Cahya DSN) | `wilayah_kodepos(kode, kodepos)`: blocks of 1,000 tuples `('11.01.01.2001', '23773'),`, one per desa. | 2,435,281 bytes |
| github.com/cahyadsn/wilayah `db/wilayah_luas.sql` (same repository and license) | `wilayah_luas(kode, nama, luas)`: km² per provinsi and kabupaten/kota, the number unquoted (`('11','Aceh',56835.019),`). The note continues over several lines and names BIG (letter B-16.10/DIGD-BIG/IGD.04.04/12/2024, 16 December 2024). Five codes lost a trailing zero (`11.1`, `12.1`, `12.2`, `14.1`, `31.0`); see "Area and population". | 26,322 bytes |
| github.com/cahyadsn/wilayah `db/wilayah_penduduk.sql` (same) | `wilayah_penduduk(kode, nama, pria, wanita, total)`: numbers quoted; row `0` is Indonesia. Kepmendagri 300.2.2-2138/2025; no reference date for the counts. | 34,429 bytes |

The level comes from the code: `35` provinsi, `35.78` kabupaten/kota, `35.78.01` kecamatan, `35.78.01.1001` desa.
Counted in the files downloaded on 2026-12-12 (the acceptance numbers):

| Level | API name | Count |
|---|---|---|
| Provinsi | `province` | 38 |
| Kabupaten/kota | `regency` | 514 |
| Kecamatan | `district` | 7,285 |
| Desa/kelurahan | `village` | 83,762 |
| Postal codes | | every desa has one; 10,632 distinct codes; 11,580 (kecamatan, code) pairs, 1.6 per kecamatan; 799 codes span more than one kecamatan |

Examples: `35` Jawa Timur, `35.78` Kota Surabaya, `35.78.01` Karang Pilang (kecamatan) with postal codes 60221 (two
desa), 60222, 60223; `35.78.01.1001` Karang Pilang (kelurahan). Names are kept as the source writes them
(`Kabupaten Aceh Selatan`, `Kota Surabaya`), except that runs of whitespace become one space and the ends are trimmed
(five names had stray spaces). Some names have only short words (`Tu`, `O'o`, `OP`, `Na IX-X`); the source files use
CRLF line ends and the postal file starts with a BOM.

The build reads the files from a pinned commit of each repository (the commit is recorded in `version.json`), so a
rebuild is reproducible.

## Free plan budget

From Cloudflare's docs (read 2026-12-12):

| Limit (Free) | Value | Consequence |
|---|---|---|
| Requests to static assets | "free and unlimited" | The list, export, and version files cost nothing and never reach the Worker. |
| Static asset files per Worker version | 20,000, at most 25 MiB each | About 11,200 files (below). A new level of detail must fit what is left. |
| `_headers` | 100 rules, 2,000 characters per line; not applied to Worker responses | Static files get CORS and caching from `public/_headers`; Worker endpoints set their own headers. |
| Worker requests | 100,000 / day | Only search, detail, and postal lookup use the Worker; cached, rate-limited per IP. |
| Worker CPU per request | 10 ms | A Worker endpoint reads at most a few small files (the largest search shard is 87 KB) and keeps them in isolate memory. |
| Subrequests per request | 50 | A Worker endpoint makes at most 5 asset or cache reads. Whether `env.ASSETS.fetch` counts as one is not stated; assumed yes. |
| Cache API | Functional on custom domains; unconfirmed on `*.workers.dev` | Optional layer; the isolate memory works everywhere. |
| Durable Object | Not used for region data | The starter's DO keeps only accounts and settings. |

## Files

All under `public/api/v1/`, generated by the build, served at `/api/v1/...`. JSON keys are English and match
wilayah.id (`code`, `name`); each list item is `{ code, name }` plus fields of its level.

| Path | Content | Files |
|---|---|---|
| `version.json` | Data version, source, counts, attribution | 1 |
| `provinces.json` | The 38 provinsi | 1 |
| `regencies/{province}.json` | The kabupaten/kota of a provinsi | 38 |
| `districts/{regency}.json` | The kecamatan of a kabupaten/kota, each with `postal_codes` | 514 |
| `villages/{district}.json` | The desa of a kecamatan, each with `postal_code` | 7,285 |
| `export/districts.json` | Every provinsi, kabupaten/kota, and kecamatan with postal codes, for sync | 1 |
| `export/villages/{province}.json` | Every desa of one provinsi with its postal code, for sync (3.2 MB in all; the largest, `33`, 322 KB, 66 KB gzipped) | 38 |
| `_index/names.json` | Every code above desa level → name (7,837 entries, 188 KB), to build paths | 1 |
| `_index/search/{key}.json` | Search shards `[[code, name], …]`: regions whose own name has a word starting with those three letters, or, for a word shorter than three letters, that whole word (`tu`). The largest, `bar`, is 87 KB | 2,829 |
| `_index/postal/{602}.json` | Postal code → desa codes, by the first three digits (471 shards) | 471 |
| `_index/words/{s8}.json` | Typo dictionary: every word of every name with how many regions use it, `[[word, count], …]`, one file per first letter and length (48,206 words; the largest, `s8`, is 15 KB) | 361 |
| `stats.json` | Area and population of every provinsi and kabupaten/kota, and Indonesia (see "Area and population"; 552 rows, 36 KB) | 1 |
| `LICENSE-DATA.txt` | The sources, their commits, the area and population sources, and both MIT license texts | 1 |
| `changes.json` | Every published data version, newest first, with the number of changes (see "Data changelog") | 1 |
| `changes/{version}.json` | One version's changelog entry in full | 1 per version |
| | **Total (built 2026-12-13, typo dictionary, village exports, stats, two changelog entries)** | **11,545 files, 17.1 MB** |

`_index/` is internal: its layout may change between versions, and the docs say so. Every list file carries a
`meta` object: the data version and the parents of the listed level, so a client gets a code's full path from the one
file it already reads.

### Examples

```json
// GET /api/v1/version.json
{ "version": "20260213-2cd4808e",
  "source": "Kepmendagri No 300.2.2-2138 Tahun 2025",
  "source_edited": { "wilayah": "2026-02-13 16:45:21", "wilayah_kodepos": "2025-06-30 10:32:27" },
  "source_commits": { "wilayah": "cahyadsn/wilayah@1d4beca…", "wilayah_kodepos": "cahyadsn/wilayah_kodepos@ba84971…" },
  "counts": { "province": 38, "regency": 514, "district": 7285, "village": 83762, "postal_codes": 10632 },
  "attribution": "Data: cahyadsn/wilayah © 2017-2025 Cahya DSN dan cahyadsn/wilayah_kodepos © 2024 Cahya DSN, lisensi MIT." }
```

```json
// GET /api/v1/districts/35.78.json
{ "data": [ { "code": "35.78.01", "name": "Karang Pilang", "postal_codes": ["60221", "60222", "60223"] },
            { "code": "35.78.02", "name": "Jambangan", "postal_codes": ["…"] } ],
  "meta": { "version": "20260213-2cd4808e",
            "parents": [ { "code": "35", "name": "Jawa Timur", "level": "province" },
                         { "code": "35.78", "name": "Kota Surabaya", "level": "regency" } ] } }
```

```json
// GET /api/v1/villages/35.78.01.json
{ "data": [ { "code": "35.78.01.1001", "name": "Karang Pilang", "postal_code": "60221" }, … ],
  "meta": { "version": "…", "parents": [ …, { "code": "35.78.01", "name": "Karang Pilang", "level": "district" } ] } }
```

```json
// GET /api/v1/export/districts.json  (311 KB, 92 KB gzipped)
{ "version": "…", "source": "…", "attribution": "…",
  "provinces": [ ["35", "Jawa Timur"] ],
  "regencies": [ ["35.78", "Kota Surabaya"] ],
  "districts": [ ["35.78.01", "Karang Pilang", ["60221", "60222", "60223"]] ] }
```

```json
// GET /api/v1/export/villages/35.json  (320 KB, 65 KB gzipped)
{ "version": "…", "source": "…", "attribution": "…",
  "province": ["35", "Jawa Timur"],
  "villages": [ ["35.78.01.1001", "Karang Pilang", "60221"] ] }
```

`version` is the date of the regions file's `last edit` and an FNV-1a fingerprint of every code, name, and postal
code: it changes whenever the data does, and a build has no clock, so rebuilding gives identical files. Export rows
are arrays to keep it small; the parent is the code minus its last segment. The village-level export (user,
2026-12-13: "pecah per provinsi") is one file per provinsi, so a client takes only the provinces it serves and none
is past about 320 KB; one file of every desa would be 3.2 MB. It carries only the desa: the levels above are in
`export/districts.json`. Each file has its own ETag, so a sync that sends `If-None-Match` per file downloads only
the provinsi that changed.

### Headers of static files

`public/_headers`:

```text
/api/v1/*
  Access-Control-Allow-Origin: *
  ! Cache-Control
  Cache-Control: public, max-age=3600, stale-while-revalidate=86400
```

Cloudflare adds an `ETag` (a hash of the file) to every static file and answers revalidation with it. A missing file
is not an asset, so the request goes to the Worker, which answers `404` JSON with CORS (below). Static files answer
`GET` and `HEAD` only.

## Worker endpoints

Three endpoints compute an answer from the static files. They live in the plugin `wilayah` as `serverApi`
`/api/v1` with `cors: true` (the pattern of `usecase/sheetapi`): no session, CORS `*`, `OPTIONS` answered. They read
files with `env.ASSETS.fetch` (binding `ASSETS` in `wrangler.jsonc`) through a small file reader, replaced in tests
because the Vitest pool has no asset layer, and keep parsed files in isolate memory (an LRU of 400 files, a few MB).
The binding is asked with the request's own origin: on Cloudflare only the path matters, and `vite dev` refuses an
unknown host. Code: `files.ts` (reader), `lookup.ts` (answers), `http.ts` (limit, version, ETag, cache, headers),
thin routes under `routes/api/v1/`. The starter sets `Cache-Control: no-store` on the request context for `/api`, and
Hono copies context headers onto a route's response, so `http.ts` sets its headers with `c.header`. Each answer carries `Cache-Control: public, max-age=3600`, an `ETag` of the data version and
the URL, `304` on a matching `If-None-Match`, and goes through the Cache API keyed by URL and data version when it
works. Errors are Indonesian in `{ "error": "…" }`: a bad code or query shape `400`, an unknown code `404`.

### Search

`GET /api/v1/search?q=karang+pilang&level=district,village&limit=10`

```json
{ "query": "karang pilang",
  "data": [
    { "code": "35.78.01", "name": "Karang Pilang", "level": "district",
      "path": "Karang Pilang, Kota Surabaya, Jawa Timur" },
    { "code": "35.78.01.1001", "name": "Karang Pilang", "level": "village",
      "path": "Karang Pilang, Karang Pilang, Kota Surabaya, Jawa Timur" } ] }
```

Names and queries are split into words the same way (`wordsOf` in `contract.ts`): accents dropped, lower case,
`'`, `’`, `` ` `` and `.` removed, every other non-alphanumeric character a separator. The query needs at least three
characters. The endpoint loads the shard of each query word (at most four): the first three letters of a longer word,
where a region's word must start with the query word, or the whole word for a shorter one, where it must equal it.
It takes the regions found that way and keeps those where every query word starts a word of the full
path (own name and parents, from `names.json`). A plain ASCII name that contains none of the query words is skipped
before it is split into words, which keeps the heaviest query (four large shards) at about 6 ms warm in
`scripts/wilayah/bench.ts`. Ranking: all words in the own name first, then an exact name match, where a name's
opening level words do not count (`Kota Bandung` and `Kabupaten Bandung` match `bandung` exactly), then a higher
level (provinsi before desa), then a shorter path, then the code. A missing `version.json` or `names.json` is `503`. `level` filters; `limit` is 1–50,
default 10.

Typos (user, 2026-12-12: build it). Only when the words find nothing, `correct` in `lookup.ts` looks at each query
word and the search runs once more with the corrections; the answer then carries `"corrected": "<words searched>"`
(`query` stays what was typed), and `/cari` says "Menampilkan hasil untuk «…»". For each word:

- A known word stays: one in the dictionary, or one that starts a word of some name (`pilan`). Checked before any
  spelling rule, since `nj` in `tanjung` is current spelling.
- Old spellings are rewritten in one pass: `dj`→`j`, `tj`→`c`, `nj`→`ny`, `sj`→`sy`, `ch`→`kh`, `oe`→`u`, `j`→`y`
  (`soerabaja` → `surabaya`, `jogjakarta` → `yogyakarta`, `djakarta` → `jakarta`).
- The correction is the dictionary word with the same first letter (of the typed or the rewritten form) at the
  smallest Damerau-Levenshtein distance (an adjacent swap is one edit): at most 1 edit for 4–6 letters, 2 from 7, none
  under 4 (too many guesses). Ties: the typed form before the rewritten one, then the word more regions use. It reads
  the dictionary files of that first letter and the lengths in reach (at most ten small files per word), and skips a
  candidate whose letters differ by more than the allowed edits before computing the distance.
- Nothing within reach: the word stays, and the answer is empty with no `corrected`.

Not covered: a wrong first letter (`wurabaya`), short words (`kebayoran bru`), and a typo that still finds something
(`makasar` finds kecamatan Makasar, not Makassar). Cost in `scripts/wilayah/bench.ts` (Bun, 2026-12-12): four
misspelled long words about 3 ms warm; the heaviest query is unchanged at about 6 ms warm, 10 ms cold.

### Detail

`GET /api/v1/regions/{code}` → the region, its level, parents, path, and `postal_codes` (distinct and sorted
for a kecamatan, the one code of a desa as a one-item list, absent for provinsi and kabupaten/kota). Read from the
parent's list file, whose `meta.parents` gives the parents. A provinsi or kabupaten/kota also gets `area_km2` and
`population: { male, female, total }` from `stats.json`, each only when the data has it (a build without
`stats.json` answers without them).

```json
// GET /api/v1/regions/35.78.01
{ "code": "35.78.01", "name": "Karang Pilang", "level": "district",
  "parents": [ { "code": "35", "name": "Jawa Timur", "level": "province" },
               { "code": "35.78", "name": "Kota Surabaya", "level": "regency" } ],
  "path": "Karang Pilang, Kota Surabaya, Jawa Timur",
  "postal_codes": ["60221", "60222", "60223"] }
```

### Postal code lookup

`GET /api/v1/postal-codes/{kodepos}` (five digits) → the desa with that code, grouped by kecamatan, with paths.

```json
// GET /api/v1/postal-codes/60221
{ "postal_code": "60221",
  "districts": [ { "code": "35.78.01", "name": "Karang Pilang", "path": "Karang Pilang, Kota Surabaya, Jawa Timur",
                   "villages": [ { "code": "35.78.01.1001", "name": "Karang Pilang" }, … ] } ] }
```

### Rate limit

Only the Worker endpoints (static files are served before the Worker runs). Per client IP (`CF-Connecting-IP`),
before any cache lookup: 120 requests per 60 seconds, then `429` with `Retry-After` and `{ "error": "Terlalu banyak
permintaan. Coba lagi sebentar." }`.
The binding is approximate (Cloudflare: counts are local per instance and per location, synced in the background,
with no stated bound). Seen on the first install (2026-12-12): 200 sequential requests on one connection got exactly
120 answers and then 429s; 380 requests sent ten at a time over separate connections all passed. It holds back one
client looping on the API, not a spread-out burst; a strict limit would need a Durable Object.

- `main` has no per-IP limit for public routes (auth's `reserveAttemptKeys` writes DO rows; mcp's `RateWindows` in
  `src/features/mcp/limits.ts` is in memory).
- `usecase/installer` uses the Workers Rate Limiting binding (`ratelimits` in `wrangler.jsonc`, `RELAY_LIMIT.limit({ key })`
  in `src/features/installer/relay.ts`). Copied here as `WILAYAH_LIMIT`. It is approximate and per location, enough
  to stop one client from spending the daily Worker quota.
- If the binding does not work on Free, the fallback is `RateWindows` from `main`'s
  `mcp/limits.ts`, held in the isolate's memory.

## MCP

Added 2026-12-13 (user: a public MCP without login, over the starter's own MCP, which serves signed-in accounts
only and leaves anonymous MCP out on purpose, docs/mcp/SPEC.md 2.3; this site has no accounts for visitors).

`POST /api/v1/mcp` (`routes/api/v1/mcp.ts`, tools in `mcp.ts`): a stateless MCP server for AI apps, read-only, no
account. It sits under the plugin's `serverApi` prefix, so the starter's session and same-Origin checks skip it (AI
apps call from their servers, with no Origin) and CORS is `*`, as for the other endpoints. It follows the starter's
`features/mcp/transport.ts`: the official SDK (`@modelcontextprotocol/server`, already a dependency), one server and
one `WebStandardStreamableHTTPServerTransport` per request (`sessionIdGenerator: undefined`, JSON responses), raw
JSON Schema through `fromJsonSchema`, revision 2025-11-25.

| Tool | Arguments | Answer |
|---|---|---|
| `wilayah.search` | `query` (3–100), `levels?` (array of levels), `limit?` (1–50) | As `/search`, typo correction included |
| `wilayah.region` | `code` | As `/regions/{code}` |
| `wilayah.children` | `code?` (none: provinsi) | `{ parents, data }` of the list file below the code (a desa has none) |
| `wilayah.postalCode` | `postal_code` | As `/postal-codes/{code}` |

- Arguments go through the same parser as HTTP (`parseSearchQuery`) and the shapes of `contract.ts` (`CODE`,
  `POSTAL_CODE`); unknown fields are refused by the SDK's validator. A refused value, an unknown code, and missing
  data are tool errors (`isError`) with the same Indonesian messages as the endpoints.
- Results are `structuredContent` plus the same JSON as text. Annotations: read-only, idempotent, closed world.
- The server's `instructions` explain the code shapes and credit the data (Cahya DSN, MIT).
- Per request: the rate limit (`WILAYAH_LIMIT`, the same 120 a minute per IP as the endpoints; every message counts),
  at most 16 KiB, one message (a batch is `400`), `Cache-Control: no-store`. `GET` and `DELETE` answer `405` (no
  event stream, no session). Answers are not put in the Cache API.
- Cost (`scripts/wilayah/bench.ts`, Bun, warm): `tools/list` 0.1 ms, `wilayah.region` 0.2 ms; a search costs what the
  search costs (the heaviest about 8 ms), the SDK adds about 0.3 ms.
- Known limit: the starter's CORS preflight for `serverApi` allows `Content-Type`, `Authorization`, and
  `X-Private-Api-Key` only, so a browser-based MCP client that sends `MCP-Protocol-Version` fails preflight. Clients
  that run on a server (Claude, ChatGPT, Claude Code) are not affected. Widening it is a change on `main`, made only
  if a real client needs it.
- `/dokumentasi` lists the tools and shows the Claude Code command (`claude mcp add --transport http wilayah
  {base}/mcp`).

## OpenAPI

Added 2026-12-13 (user). `GET /api/v1/openapi.json` (`routes/api/v1/openapi.json.ts`, document in `openapi.ts`): an
OpenAPI 3.1 document of every GET (the static files and the Worker endpoints) and of `POST /mcp` (described briefly:
its protocol is JSON-RPC). For importing into Postman, Insomnia, or Bruno and for client and type generators.

- Made by the Worker per request, so `servers` is this installation's own `{origin}/api/v1` and no file is added to
  the asset budget. `info.version` is the app version (`BUILD.version`), `info.description` carries the data
  attribution from `version.json` (when present). Not rate-limited; `Cache-Control: public, max-age=3600`, ETag = the
  FNV-1a hash of the document (it changes with the app, not with the data, so it is not keyed by the data version as
  the other endpoints are), `304` on a match. CORS `*` from the `serverApi` prefix.
- Response shapes are zod schemas in `openapi.ts` (zod 4, `z.toJSONSchema`, draft 2020-12, the dialect of OpenAPI
  3.1), registered as `components.schemas` (`Version`, `RegionList`, `DistrictList`, `VillageList`, `DistrictExport`,
  `VillageExport`, `ChangeList`, `ChangeEntry`, `SearchResult`, `RegionDetail`, `PostalLookup`, `Error`, ...).
  Objects are strict (`additionalProperties: false`), rows are tuples (`prefixItems`).
- Kept true by tests rather than by hand: `openapi.test.ts` checks that every route file under `routes/api/v1/` and
  every kind of generated file (all but `_index/` and `LICENSE-DATA.txt`) is described, that the fixture's files, a
  changelog with every kind of change, and the endpoints' answers (errors included) parse with the document's own
  schemas, and that every `$ref` resolves. `full-data.test.ts` parses the committed samples always and every
  regenerated file when `data/wilayah/` exists.
- `_index/` stays undocumented on purpose (internal, may change); the document says so.
- `/dokumentasi` links it near the top, with an `openapi-typescript` example.

## Area and population

Added 2026-12-13 (user; PLAN phase 11). From `wilayah_luas.sql` and `wilayah_penduduk.sql` (Source data), pinned in
`sources.json` under `wilayah`, so `wilayah:data` downloads them and `wilayah:update` watches them. Parsed by
`parseAreas`/`parsePopulation` (`parse.ts`: the tuple parser reads quoted strings and plain numbers, and a note's
continuation lines), joined in `stats.ts`, written by `generate.ts`.

- Codes: a source code that is not one of our provinsi or kabupaten/kota is repaired only when exactly one of ours
  has the same digits without trailing zeros (`11.1` ↔ `11.10`, `31.0` ↔ `31`) and the same name as words (`Kab`
  read as `Kabupaten`); the build prints each repair. Anything else is a data problem and stops the build, as are a
  code given twice, `pria + wanita ≠ total`, a provinsi whose population is not the sum of its kabupaten/kota (or
  whose area differs from theirs by more than 0.01 km²), and an Indonesia row that is not the sum of the provinsi.
  Our names win over the source's (`Kab Timor Tengah Selatan`).
- A region of ours without a figure gets `null` there (the build prints which), and the sums it is part of are not
  checked: a new kabupaten in the code list does not block an update.
- `stats.json`: `{ version, sources: { area, population }, source_edited: { area, population }, attribution,
  indonesia: { area_km2, population }, data: [[code, name, area_km2, male, female, total], …] }`, provinsi and
  kabupaten/kota in code order. `sources.area` is the note from "Badan Informasi Geospasial" on, `sources.population`
  from "Kepmendagri" on. Indonesia's area is the sum of the provinsi (the source has no row): 1,890,179.784 km²;
  population 284,973,643 (row `0`).
- The data version's fingerprint covers the figures, so endpoint ETags and the Cache API move when only a figure
  changes. Adding them made version `20260213-b594e983` from the same regions as `20260213-2cd4808e`.
- Unchanged on purpose: the list files and both exports (wilayah.id clients, `usecase/shopkit`, `usecase/donations`).
- `/regions/{code}` and the MCP tool `wilayah.region` add the figures (Detail); `/dokumentasi` has a `stats.json`
  entry; `/atribusi` and `LICENSE-DATA.txt` name both sources.

## Build and data updates

`bun run wilayah:data` downloads the two source files at the pinned commits and SHA-256 hashes (`scripts/wilayah/sources.json`), with the two `LICENSE` files, into
`data/wilayah/` (gitignored). `bun run wilayah:build` then:

1. parses both files with a strict tuple parser (header meta, quoting, doubled quotes; an error names the file and
   line), never executing SQL;
2. validates: code shapes, names (1–100 characters, no control characters), postal codes `^\d{5}$`, every code's
   parent exists, no duplicate code, every desa has a postal code, no postal code without a desa; prints the counts;
3. writes every file of "Files" into a fresh `public/api/v1/` (stale files from a previous build are removed),
   deterministically (sorted, stable JSON), and fails if there would be more than 19,000 files in `public/`;
4. prints what changed against the previous build: counts per level, codes added and removed, names changed.

Parsing and generating are pure functions in `src/features/wilayah/` (`parse.ts`, `generate.ts`, with `contract.ts`),
tested in Vitest; the scripts (`scripts/wilayah/data.ts`, `build.ts`) only fetch, read, and write files. A full build
takes about two seconds.

The generated files are committed (decided 2026-12-12): deploys, `vite build`, the release workflow of `main`
(`scripts/release.ts` runs `vite build` directly, before any project script), and `vite dev` all see them without a
new hook on `main`, and a data update shows up in review as a diff of the regions that changed. A data update is
then: `wilayah:update` (or change the pinned commits by hand and `wilayah:data`), `wilayah:build`, review the summary
and the new changelog entry, commit both, release, upgrade the install (each with the user's approval). Going back is a Cloudflare rollback to the previous Worker version, or reverting the commit.

## Data changelog

Added 2026-12-13 (user: "lanjut nomor 1", a data update routine with a public changelog).

`bun run wilayah:update` (`scripts/wilayah/update.ts`) asks GitHub for the latest commit of each source repository's
default branch, downloads the pinned files at that commit, and compares their SHA-256 with `sources.json`. A commit
that changes them is pinned (commit and hashes, in the file's one-line-per-file layout) and its files saved in
`data/wilayah/`; a commit that leaves them byte for byte the same is not, since it would change no data, only the
commit shown on `/atribusi`. `--check` only reports. Unauthenticated GitHub API: 60 calls an hour, two per run.

`bun run wilayah:build` keeps one changelog entry per data version in `scripts/wilayah/changelog/{version}.json`
(committed, the history; `public/api/v1/` is rewritten whole, so it cannot live there):

```json
{ "version": "20260213-2cd4808e", "previous": "20260129-8299ba2b",
  "source_edited": { … }, "source_commits": { … }, "counts": { … },
  "added": [["code", "name"]], "removed": [["code", "name"]],
  "renamed": [["81.05.16.2002", "Kwamor Kecil Ata", "Kwamor Kecil Mata Ata"]], "postal": [["code", "old", "new"]] }
```

- The entry compares the new build with the build in `public/api/v1/` before it (`snapshotOf` and `diffSnapshots`
  in `changes.ts`, on the list files: every code with its name, and each desa's postal code). A kecamatan's
  `postal_codes` follow from its desa and are not listed again.
- `stats` (entries from `20260213-b594e983` on): the provinsi and kabupaten/kota whose area or population differs
  from the previous build's `stats.json`, or that got or lost a figure, `[code, name]` (`statsSnapshotOf`,
  `diffStats`). A previous build without `stats.json` counts every region with figures, so `20260213-b594e983` lists
  all 552. `changes.json` counts it as `changes.stats`; older entries have neither. `/perubahan` shows it as
  "Berganti luas atau penduduk", or as "Kini punya data luas dan penduduk" when the previous entry has no `stats`: the
  figures were new then, not changed (`firstStats` in `public/parts.tsx`; the entry itself stays as published).
- No entry yet and no other version to compare with: the first entry, `previous: null`, empty lists. That is
  `20260213-2cd4808e`, the version published before the changelog existed.
- An entry that exists is never rewritten, so building again (or going back to an older version) keeps history.
- Every entry is published: `changes.json` (each entry with `changes: {added, removed, renamed, postal, stats?}` counts
  instead of the lists, newest first by version, which starts with the source's edit date) and
  `changes/{version}.json` (the entry). `changelogFiles` refuses a malformed or repeated version.

Checked on real data (2026-12-13): building `cahyadsn/wilayah` at `60e6391` (2026-01-29) and then at the pinned
commit gave one change, the desa 81.05.16.2002 renamed from "Kwamor Kecil Ata" to "Kwamor Kecil Mata Ata", as the
upstream commit message says. Both upstream repositories had no newer data files on 2026-12-13
(`wilayah_kodepos` has newer commits, its files unchanged).

Pages: `/perubahan` lists the versions with their counts ("1 berganti nama."), the current one marked;
`/perubahan/{version}` shows each list (at most 300 rows each, then a link to the JSON), each region with its
level and parents from `names.json` (a removed region's missing parent shows as its code), and links to the
previous version. The home page's version and the footer link there.

## Pages

The plugin serves `/` (so `home` is disabled) and the docs; `notes` is disabled. Public pages are Hono JSX without
client JavaScript, in Indonesian. `src/project/public.tsx` replaces the starter's frame: its header plus links to
`/cari` and `/dokumentasi`, without the starter's "Masuk" link (user, 2026-12-13: visitors have no account; an admin
opens `/admin` directly), and a footer crediting the data ("Data wilayah dan kode pos © 2017-2025 Cahya DSN,
berlisensi MIT", linking to `/atribusi`) on every public page, the 404 page included. `src/project/head.tsx` adds
`src/project/public.css` to public pages only.

- `/`: what the API is, a search box (a plain `GET` form to `/cari`), the counts, a `curl` line, links to the docs
  and attribution, and the source line from `version.json`.
- `/cari?q=`: the search endpoint's code rendered as a list (up to 50), each result linking to its
  `/api/v1/regions/{code}`. Same query rules and the same per-IP limit as the endpoint (`overLimit` in `http.ts`);
  a refused query answers `400` with the reason.
- `/dokumentasi`: each file and endpoint with its parameters, a `curl` and a `fetch` example with the request's own
  base URL, and an example response read from the deployed files (lists cut to two items). Also caching and ETag,
  the rate limit, errors, wilayah.id compatibility, and the note that `_index/` is internal.
- "Coba": a plain `GET` form per endpoint to `/coba?jenis=…&kode=…` (or `q=` for search), which checks the code's
  shape and redirects (`302`) to the API URL in a new tab; a GET form cannot put a value into a path.
- `/atribusi`: the sources pinned to their commits, the decree, the data version, and `LICENSE-DATA.txt` (both MIT
  notices) in full. `/atribusi.txt` serves that file as plain text.
- `/perubahan` and `/perubahan/{version}`: the data changelog (see "Data changelog").
- `/app` sends an admin to `/admin` (another account sees a short note), and the account menu has no link to it;
  Koneksi MCP (`/app/mcp`) is in the admin sidebar; `/admin` ("Data wilayah") shows the counts,
  the version, and the sources' dates and commits from `version.json`, and that new data
  comes with a new version of the app (whoever installed it cannot build).
  No data management in the admin.

## Security and privacy

- The API is read-only and stores nothing about callers; the rate limiter holds counters only.
- The build never executes the uploaded SQL; it parses tuples.
- No personal data in the dataset.

## Attribution

Both sources are MIT. The copyright and permission notices ("© 2017-2025 Cahya DSN" for wilayah, "© 2024 Cahya
DSN" for wilayah_kodepos, with the MIT text) are on `/atribusi` and `/atribusi.txt`, a short credit is in the footer
of every public page and in `/dokumentasi`, the `attribution` field is in `version.json` and the export, and
`public/api/v1/LICENSE-DATA.txt` sits beside the generated files.

## Acceptance

With the source files of 2026-12-12 (the full-data tests skip when `data/wilayah/` is absent; the generated files are
checked in CI either way):

1. `version.json` counts are 38 / 514 / 7,285 / 83,762 and 10,632 postal codes; the export has 7,285 kecamatan and
   11,580 kecamatan–postal pairs; `public/` has fewer than 19,000 files.
2. `search?q=karang+pilang` returns kecamatan `35.78.01` first with path "Karang Pilang, Kota Surabaya, Jawa Timur";
   with `level=district` only kecamatan; `q=ka` is `400`.
3. `districts/35.78.json` lists Karang Pilang with `postal_codes` `["60221","60222","60223"]`; `regions/35.78.01`
   has those postal codes and parents Jawa Timur, Kota Surabaya; `postal-codes/60221` lists kecamatan `35.78.01` with
   two desa.
4. `regions/99` is `404`, `regions/3x` is `400`; `/api/v1/villages/99.99.99.json` (no file) answers `404` JSON with
   CORS from the Worker.
5. `provinces.json`, `regencies/35.json`, `districts/35.78.json`, `villages/35.78.01.json` pass donations' parser
   (commit `7171c1388`, copied into the test).
6. Static files answer with `Access-Control-Allow-Origin: *`, the `Cache-Control` of `_headers`, and an `ETag`
   (checked on `vite preview`, since `vite dev` does not apply `_headers`); Worker endpoints answer CORS, `ETag`,
   `304` on `If-None-Match`, `OPTIONS`, and refuse `POST`.
7. Building twice from the same sources gives byte-identical files; a broken tuple fails the build with its line; a
   desa whose kecamatan is missing fails the build.
8. More than the limit from one IP in a minute answers `429` with `Retry-After` and CORS (the local runtime runs the
   Rate Limiting binding, so the test uses the real binding).
9. `/`, `/cari`, `/dokumentasi`, `/atribusi` render without a session, show the copyright notices, and fit 360 px.

## Decisions on the open questions (user, 2026-12-12)

1. The generated files are committed; no build hook on `main`.
2. Search is word-prefix matching from three letters. Typo tolerance is noted for later (PLAN, "Later").
3. Paths and keys are English, as wilayah.id.
4. Rate limit: the Rate Limiting binding at 120 requests per minute per IP on the Worker endpoints, with the
   in-memory fallback only if the binding fails on Free.
5. It runs on a custom subdomain, so the Cache API layer is used.
