# Memokit: build plan

Status: done. Released up to `memokit/v0.1.6` (2026-12-19); v0.1.7 is committed and waits for its release. Requirements: [`SPEC.md`](SPEC.md). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Work on branch `usecase/memokit` in worktree `../websiap-starterkit-memokit`; take starter updates with `bun run sync-main`.
- All Memokit code lives in `src/features/memokit/` (migrations `memokit_0001_...`, tables `mk_*`, `Db` RPC methods `memokit*`). Access and ownership (`user_id`) are resolved inside `src/features/memokit/server.ts`.
- Every `Db` RPC method that writes is wrapped in `write(...)`, one that only reads in `read(...)`. Never `await` between a check and a write inside `write(...)`.
- Never edit starter files outside `SHARED_FILES` (`bun run init-project --check` enforces this); configure the app through `src/project/` and `src/features/memokit/`.
- Each phase ends with `bun run init-project --check`, `bun run check`, `bun run test`, and (when UI changes) a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- Rewrite `docs/memokit/HANDOFF.md` at the end of every session, in the same commit as the work.

## Phases

### 0. Project setup

- [x] Worktree `../websiap-starterkit-memokit` on branch `usecase/memokit` created and initialized with `bun run init-project memokit` (`MemokitDb`); `bun run init-project --check` passes.
- [x] SPEC approved by the user and open questions resolved.
- Optional prototypes not requested; review the working screens at both target widths.
- [x] Project configuration in `src/project/config.ts` (`appName: 'Memokit'`, `areas: 'combined'`, disable unused starter plugins per approved SPEC), `src/project/env.d.ts` (`AI` & `VECTORS` bindings), `wrangler.jsonc` (`ai` + `vectorize` bindings), and `src/project/installer.json` (title, description, vectorize index shape matching `usecase/feedback` / `usecase/sapabot`).

Exit: SPEC approved, project config and bindings wired, `bun run init-project --check`, `bun run check`, and `bun run test` pass.

### 1. Core memories, privacy filter, tombstones, and FTS5 search

Plugin: `src/features/memokit/`

- [x] Migration `memokit_0001_core`: `mk_spaces`, `mk_memories`, `mk_memories_fts` (FTS5 `unicode61`), `mk_tombstones`, `mk_vectors`, `mk_vector_deletes` (list vector tables in `rowlessTables`).
- [x] `contract.ts` (types, limits, parsers, content normalization + SHA-256 hash) and `privacy.ts` (secret detector/redactor for `mask` and `strict` modes).
- [x] `settings.ts` (`memokit.privacyMode`, `memokit.semanticSearch`, `memokit.mcpFence`).
- [x] `server.ts` + `plugin.ts`: memories CRUD (`memokitListMemories`, `memokitGetMemory`, `memokitCreateMemory`, `memokitUpdateMemory`, `memokitForgetMemory`), tombstones (`memokitListTombstones`, `memokitRemoveTombstone`), FTS5 search (`memokitSearchFts`), stats (`memokitStats`).
- [x] API routes under `routes/api/memokit/` (`memories`, `tombstones`, `search`, `stats`).
- [x] Web UI in `app/`: `/app` (Memori list with `DataTable` + quick remember form + search + `DetailDrawer` for edit/pin/forget), `/app/tombstones` (Daftar Tolak), and `client.ts` sidebar entries.
- [x] Tests in `src/features/memokit/core.test.ts`.

Exit: Owner can store, search (FTS5), edit, pin, and forget memories with privacy filtering and tombstone enforcement in web UI and API. Tests: `TC-01`, `TC-02`, `TC-03`, `TC-04`.

### 2. Hybrid semantic search (Workers AI + Vectorize + RRF) and MCP tools

Plugin: `src/features/memokit/` (reusing `usecase/feedback` & `usecase/sapabot` `vectors.ts`/`semantic.ts` pattern and starter `src/features/mcp/` + `src/features/notes/tools.ts`)

- [x] `vectors.ts`: Workers AI (`@cf/google/embeddinggemma-2`, 256d) + Vectorize wrapper with `user_id`/`space_id`/`entity_type` metadata and `setVectorStoreDouble` for tests.
- [x] `semantic.ts`: RRF fusion (`k=60`) + pin/importance/salience/decay boost + automatic FTS5 fallback + batched `syncVectors` (deletes first, then upserts).
- [x] API routes: `POST /api/memokit/recall` and `POST /api/memokit/sync` + semantic status endpoint.
- [x] `tools.ts`: MCP tools (`memokit.recall`, `memokit.search`, `memokit.get`, `memokit.list`, `memokit.stats`, `memokit.remember`, `memokit.update`, `memokit.forget`, `memokit.tombstone_remove`) with `<memokit-stored-data>` fencing and tag escaping.
- [x] Update `/app` search bar to show *Hibrida* vs *Kata kunci* mode and vector sync status.
- [x] Tests in `src/features/memokit/semantic-mcp.test.ts`.

Exit: AI agents connect via `/mcp` (OAuth) to remember and recall memories with hybrid RRF ranking, FTS5 fallback, and fenced read output. Tests: `TC-05`, `TC-06`, `TC-07`, `TC-12`.

### 3. Spaces and knowledge documents with wikilinks

Plugin: `src/features/memokit/`

- [x] Migration `memokit_0002_docs`: `mk_documents`, `mk_doc_chunks`, `mk_doc_chunks_fts`, `mk_doc_links`.
- [x] `chunker.ts`: Markdown heading/paragraph splitter + `[[doc-slug]]` wikilink extractor.
- [x] `server.ts` + `plugin.ts`: Spaces CRUD (`memokitListSpaces`, `memokitSaveSpace`, `memokitDeleteSpace`) and Documents CRUD (`memokitListDocs`, `memokitGetDoc`, `memokitSaveDoc`, `memokitDeleteDoc`) with automatic chunk FTS5 + vector queue updates and bidirectional `mk_doc_links` sync.
- [x] API routes under `routes/api/memokit/spaces/` and `routes/api/memokit/docs/`, plus MCP tools (`memokit.space_list`, `memokit.space_create`, `memokit.doc_get`, `memokit.doc_list`, `memokit.doc_save`).
- [x] Web UI: `/app/spaces` (space manager + filter on `/app`), `/app/docs` and `/app/docs/[slug]` (Markdown editor, preview, linked memories panel).
- [x] Tests in `src/features/memokit/spaces-docs.test.ts`.

Exit: Owner and MCP agents organize memories into spaces and manage searchable Markdown documents with bidirectional `[[slug]]` links. Tests: `TC-08`, `TC-09`.

### 4. Relationship graph and time-travel

Plugin: `src/features/memokit/`

- [x] Migration `memokit_0003_edges`: `mk_edges`.
- [x] `server.ts` + `plugin.ts`: edge CRUD (`memokitCreateEdge`, `memokitDeleteEdge`, `memokitGetGraph`) with atomic `supersedes` (`valid_to` + `superseded_by`), backlinks, and `at` time-travel filter in `recall`/`list`.
- [x] API routes under `routes/api/memokit/edges/` and MCP tools (`memokit.link`, `memokit.graph`, plus `at` param on `memokit.recall` and `memokit.list`).
- [x] Web UI: Relations panel in Memory `DetailDrawer`, time-travel date filter on `/app`, and `/app/graph` (relations, contradictions, superseded history).
- [x] Tests in `src/features/memokit/graph-timetravel.test.ts`.

Exit: Owner and MCP agents link memories, supersede outdated facts cleanly, and query point-in-time memory states. Tests: `TC-10`, `TC-11`.

### 5. Maintenance (dream cycle), import/export, and personal HTTP API keys

Plugin: `src/features/memokit/` (reusing `usecase/flowkit` `alarm` pattern and `usecase/sheetapi` `serverApi` + API key pattern)

- [x] Migration `memokit_0004_ops`: `mk_api_keys` and `mk_maintenance_runs` (both in `rowlessTables`).
- [x] `alarm` hook + `steps(...)` RPC for background vector sync and scheduled dream cycle (recompute `decay_score`, rebuild `mk_doc_links`, report orphans).
- [x] JSONL export (`GET /api/memokit/export`) and import (`POST /api/memokit/import`) with validation, deduplication, and tombstone checks.
- [x] `serverApi` (`/api/v1/memokit`) with personal Bearer API keys (`read` and `write` scopes, SHA-256 hashed, revocable).
- [x] Web UI: `/app/maintenance` (vector status, manual sync & dream cycle triggers, orphan list, JSONL import/export) and `/app/api-keys` (create, copy once, revoke).
- [x] Tests in `src/features/memokit/ops-api.test.ts` + full browser check at desktop and 360 px.

Exit: Background maintenance, full JSONL portability, and personal HTTP API keys work end-to-end; all screens verified at desktop and 360 px. Tests: `TC-13`, `TC-14`, `TC-15`, `TC-16`.

### Last. Release

- [x] Verify installer metadata in the packaged ZIP, push `usecase/memokit`, and tag `memokit/v0.1.0` on the user's request (`websiap-release`).
- [x] Sync the starter's MCP updates, release `memokit/v0.1.1`, and offer it in the Websiap catalog (tags: Pribadi & Keluarga, Developer, AI, API & Otomasi).

## Later

- Raw capture queue (`memokit.capture`) + scheduled LLM fact extraction (using configurable provider in admin settings, reusing `usecase/ai-agent-meal-helper` / `usecase/feedback` pattern).
- Automatic cosine `similar_to` edge discovery during dream cycle.
- Optional lightweight CLI wrapper (`npx` / `bunx`) talking to `/api/v1/memokit`.

## Progress log

- 2026-12-18: created branch `usecase/memokit` in worktree `../websiap-starterkit-memokit`, ran `bun run init-project memokit` (`MemokitDb`), drafted `AGENTS.project.md`, `docs/memokit/SPEC.md`, `docs/memokit/PLAN.md`, and `docs/memokit/HANDOFF.md` (user).
- 2026-12-19: approved the four decisions and completed phases 0–5 (commit: `feat(memokit): implement personal memory, hybrid recall and agent access`). TC-01–15 passed in workerd; TC-16 passed in Chromium at 1366 and 360 px. Project check, typecheck, build, and full tests passed (653 passed, 23 skipped). Workers AI and Vectorize used a test double, not a deployed index.
- 2026-12-19: pushed `usecase/memokit` and verified the remote tag `memokit/v0.1.0` at `752414d`. The local installer ZIP passed its smoke test, checksum, and catalog metadata checks.
- 2026-12-19: fast-forwarded the branch to starter `1f22652` (coding-agent OAuth, manual MCP tokens) and ran `sync-upstream --verify origin/main` (typecheck, 670 tests passed). Tagged `memokit/v0.1.1` at `c34ee67`; release run 50426509232 passed and uploaded the installer to R2. MCP checks on the installed instance confirmed privacy masking, tombstones, and working paraphrase recall, and exposed two limits: no Vectorize score floor, and a roughly one-minute index lag for new memories.
- 2026-12-19: released `memokit/v0.1.2` at `7374658` (run 50429246460, upload to R2 succeeded). `recall` now drops Vectorize neighbours below cosine `0.35` before RRF (TC-17, `SEMANTIC_MIN_SCORE`); full suite 671 passed. The catalog offers `0.1.2` with `follow_latest` true (the owner's setting). The installed instance still runs the older build until it is reinstalled from the catalog.
- 2026-12-19: comprehensive MCP test of the installed v0.1.2 instance (72 memories, 1 document) found that the `0.35` floor filtered nothing (unrelated queries returned 50+ hits), that salience, pin, and recency boosts outranked more relevant hits, and that type, tag, and pin filters only saw the top 50 neighbours. Fixed in the working tree, not yet committed or released: the floor is the admin setting `memokit.semanticMinScore` (default `0.5`), boosts are tie-breakers of a few percent, filtered recalls ask Vectorize for 100 neighbours, `get` counts accesses once a day (`recall` still never writes), `forget` with `reason: wrong` returns `tombstone_id`, and keyword search ignores filler words and merges memory and document hits by position. Full suite 677 passed, 24 skipped.
- 2026-12-19: `recall` hits carry `similarity` (cosine of the vector neighbour) in the API, the MCP tool, and a badge in `/app`, so `memokit.semanticMinScore` can be calibrated by numbers. Working tree only, for v0.1.4; not committed.
- 2026-12-19: released `memokit/v0.1.4` at `b7ff815` (similarity on recall hits). `memokit/v0.1.3` at `c51c4da` was released earlier the same day (run 50440149436).
- 2026-12-19: MCP onboarding card on `/app` (`app/McpOnboarding.tsx`): one-click enable, endpoint and per-client steps, detects the first connection. Uses only the starter's settings and connection routes; `mcp-onboarding.test.ts` pins that contract. Working tree, for v0.1.5; not committed.
- 2026-12-19: working tree for v0.1.6: `recall` `order: similarity`, more filler words ignored in keyword search, and a confirmation dialog before removing a relation (graph page and memory drawer; both used to delete on one click with an unlabeled icon). The search box losing characters is a bug of the starter's `DataTable` `SearchBox` (it rewrote the text from the trimmed URL value); fixed on a starter branch `fix/data-table-search-box`, to reach this branch through `sync-upstream`. Not committed.
- 2026-12-19: released `memokit/v0.1.6` at `2e44dcf` (order by similarity, filler words, relation removal asks first; starter PR #30 fixed the search box).
- 2026-12-27: work for v0.1.7: `spoken-secrets.ts` masks passwords and PINs in ordinary sentences, and turning semantic search off empties the Vectorize index (TC-18). Release notes in `src/project/release-notes.md`. Committed locally, not pushed or tagged.
