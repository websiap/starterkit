# Handoff: Memokit

## Where the work stands (2026-12-19)

- Released and on `origin`: `usecase/memokit` with tags `memokit/v0.1.0` to `v0.1.6`. `v0.1.3` (`c51c4da`) fixed the ranking, filters, access tracking, tombstone id, and keyword search found by the comprehensive MCP test of v0.1.2. `v0.1.4` (`b7ff815`) adds `similarity` (cosine, 3 decimals) to hybrid `recall` hits: in the API, the MCP tool, and a badge in `/app`. Keyword-only hits have none. `v0.1.5` adds a card on `/app` (`app/McpOnboarding.tsx`) that enables MCP in one click and guides the first connection. It was never exercised in a browser, only typechecked and its API contract tested; check it visually first. The per-client steps in it come from memory, so verify the menu names.
- `v0.1.6` adds `recall` `order: similarity` (API, MCP, a select in `/app`), more ignored filler words (`mau`, `banget`, ...), and a confirmation dialog before removing a relation (graph page and memory drawer). The search box dropping characters was a starter bug in `DataTable`'s `SearchBox`, fixed on `main` in PR #30 (merged) and merged into this branch; it was checked in a real browser, not by an automated test (no DOM in the suite). The catalog offer is not saved for `0.1.3` to `0.1.6` yet (it needs the Websiap MCP and the owner's go-ahead; `follow_latest` is true today).
- The default floor `memokit.semanticMinScore` is `0.5` and **unmeasured**. The test instance `test2-memokit` still runs v0.1.2.
- The test data is still on `test2-memokit`: 72 memories (tag `eval-vektor`), the document `eval-panduan-onboarding`, and the space `eval-sandbox`. MCP has no tool to delete a document or space; use the web UI.

## Next

- Reinstall `test2-memokit` from the catalog (v0.1.5). Then calibrate: set `memokit.semanticMinScore` to `0`, run unrelated queries ("cara menyetel gitar akustik") and paraphrases, read the badges, and set the floor between the highest unrelated score and the lowest correct paraphrase. Then change the default in `settings.ts` if the owner wants it.
- Baseline of the 36-query run (corpus and queries are in an earlier session transcript) on v0.1.2: rank 1 for 21 of 36 answerable queries (58%), top 3 for 83%, top 5 for 92%, MRR 0.72. Re-run it after the reinstall.
- Still open: paraphrase queries over documents are weak (1 of 3 at rank 1), and the document prefix (`title: none | text:`) for memories was never A/B tested.
- Not testable over MCP: user isolation (TC-01), backup of vector tables (TC-12), dream cycle, JSONL, API keys, and the UI (TC-13 to TC-16).
- Raising semver: sync, verify, tag `<project>/v<version>`, wait for the release workflow, then save the catalog release with `offered_version` and the owner's `follow_latest`.

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts`, `knowledge.ts`, `semantic.ts`, and `ops.ts` implement personal memory, documents and graph, ranking and maintenance, and JSONL and key handling. `tools.ts` exposes 15 MCP tools. Six test files cover the plugin.
- `src/project/`: combined navigation, settings overrides, binding types, installer metadata. Memokit replaces the starter `home` plugin; `/` and `/admin` lead to `/app`. `notes` and `mail` are disabled.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys and maintenance runs are excluded from SQL backup data, as are vector state and deletion queues.

## Good to know

- Local development: `bun run dev` (verified on port 5187). Do not run preview concurrently or reset local state.
- Local search defaults to FTS5. Tests exercise hybrid search through `setVectorStoreDouble`; the floor test relies on the `hewan → kucing` synonym in its fake embedding.
- Real bindings in dev need `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and consume quota.
- Privacy defaults to `mask` with optional `strict`. JSONL uploads include the JSON envelope in the 512 KiB request limit. A tombstone conflict aborts the batch rather than restoring a rejected value.
