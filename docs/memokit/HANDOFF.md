# Handoff: Memokit

## Where the work stands (2026-12-19)

- Released and on `origin`: `usecase/memokit` at `394e38e` with tags `memokit/v0.1.0`, `v0.1.1`, and `v0.1.2` (`7374658`). The catalog offers `0.1.2`.
- **Uncommitted, unreleased (planned `v0.1.3`)**: fixes from a comprehensive MCP test of an installed v0.1.2 instance (`test2-memokit`). Changed files: `semantic.ts`, `server.ts`, `plugin.ts`, `settings.ts`, `vectors.ts`, `tools.ts`, the memokit tests, and `SPEC.md`/`PLAN.md`. `bun run check`, `init-project --check`, and the full suite pass (677 tests, 24 skipped). Nothing is committed, tagged, or deployed.
- What the test found and what changed:
  - The `0.35` floor filtered nothing (unrelated queries returned 50+ hits). The floor is now the admin setting `memokit.semanticMinScore`, default `0.5`. **The right value is unmeasured**: the server returns no scores and nothing was run against the Cloudflare account.
  - Boosts (pin, salience, importance, recency) outranked more relevant hits. They are now tie-breakers: a pinned, important decision gains about 3.5%.
  - Type, tag, and pin filters ran after Vectorize's top 50. Filtered recalls now ask for 100. Filtering inside the index still needs Vectorize metadata indexes and a re-sync.
  - `get` now counts an access at most once a day (`memokitGetMemory` is a write method). `recall` still never writes; that is the SPEC, so `access_count` stays 0 after recall.
  - `forget` with `reason: wrong` returns `tombstone_id`; `memokit.tombstone_remove` takes that id.
  - Keyword search skips filler words and merges memory and document hits by position within each table.
- The test data is still on the `test2-memokit` instance: 72 memories (tag `eval-vektor`), the document `eval-panduan-onboarding`, and the space `eval-sandbox`. MCP has no tool to delete a document or space; use the web UI.

## Next

- Commit and release `v0.1.3` when the owner asks, then reinstall the instance from the catalog. The 36-query run (corpus and queries are in the earlier session transcript) gave a baseline on v0.1.2: rank 1 for 21 of 36 answerable queries (58%), top 3 for 83%, top 5 for 92%, MRR 0.72.
- After reinstalling, calibrate `memokit.semanticMinScore` in admin settings: unrelated queries ("cara menyetel gitar akustik") must return `total` 0 while paraphrases still return their memory. Consider returning the similarity in `recall` hits if tuning by trial is too slow.
- Still open from the test: paraphrase queries over documents are weak (1 of 3 at rank 1), and the document prefix (`title: none | text:`) for memories was never A/B tested.
- Not testable over MCP: user isolation (TC-01), backup of vector tables (TC-12), dream cycle, JSONL, API keys, and the UI (TC-13 to TC-16).
- Raising semver: sync, verify, tag `<project>/v<version>`, wait for the release workflow, then save the catalog release with `offered_version` and the owner's `follow_latest` (true today).

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts`, `knowledge.ts`, `semantic.ts`, and `ops.ts` implement personal memory, documents and graph, ranking and maintenance, and JSONL and key handling. `tools.ts` exposes 15 MCP tools. Six test files cover the plugin.
- `src/project/`: combined navigation, settings overrides, binding types, installer metadata. Memokit replaces the starter `home` plugin; `/` and `/admin` lead to `/app`. `notes` and `mail` are disabled.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys and maintenance runs are excluded from SQL backup data, as are vector state and deletion queues.

## Good to know

- Local development: `bun run dev` (verified on port 5187). Do not run preview concurrently or reset local state.
- Local search defaults to FTS5. Tests exercise hybrid search through `setVectorStoreDouble`; the floor test relies on the `hewan → kucing` synonym in its fake embedding.
- Real bindings in dev need `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and consume quota.
- Privacy defaults to `mask` with optional `strict`. JSONL uploads include the JSON envelope in the 512 KiB request limit. A tombstone conflict aborts the batch rather than restoring a rejected value.
