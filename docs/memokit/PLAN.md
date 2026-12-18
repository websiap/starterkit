# Memokit: build plan

Status: Phase 0, step 2 (2026-12-18). Requirements: [`SPEC.md`](SPEC.md). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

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
- [ ] SPEC approved by the user and open questions resolved.
- [ ] Optional: prototypes for main screens (`docs/memokit/prototypes/`) reviewed if requested.
- [ ] Project configuration in `src/project/config.ts` (`appName: 'Memokit'`, `areas: 'combined'`, disable unused starter plugins per approved SPEC), `src/project/env.d.ts` (`AI` & `VECTORS` bindings), `wrangler.jsonc` (`ai` + `vectorize` bindings), and `src/project/installer.json` (title, description, vectorize index shape matching `usecase/feedback` / `usecase/sapabot`).

Exit: SPEC approved, project config and bindings wired, `bun run init-project --check`, `bun run check`, and `bun run test` pass.

### 1. Core memories, privacy filter, tombstones, and FTS5 search

Plugin: `src/features/memokit/`

- [ ] Migration `memokit_0001_core`: `mk_spaces`, `mk_memories`, `mk_memories_fts` (FTS5 `unicode61`), `mk_tombstones`, `mk_vectors`, `mk_vector_deletes` (list vector tables in `rowlessTables`).
- [ ] `contract.ts` (types, limits, parsers, content normalization + SHA-256 hash) and `privacy.ts` (secret detector/redactor for `mask` and `strict` modes).
- [ ] `settings.ts` (`memokit.privacyMode`, `memokit.semanticSearch`, `memokit.mcpFence`).
- [ ] `server.ts` + `plugin.ts`: memories CRUD (`memokitListMemories`, `memokitGetMemory`, `memokitCreateMemory`, `memokitUpdateMemory`, `memokitForgetMemory`), tombstones (`memokitListTombstones`, `memokitRemoveTombstone`), FTS5 search (`memokitSearchFts`), stats (`memokitStats`).
- [ ] API routes under `routes/api/memokit/` (`memories`, `tombstones`, `search`, `stats`).
- [ ] Web UI in `app/`: `/app` (Memori list with `DataTable` + quick remember form + search + `DetailDrawer` for edit/pin/forget), `/app/tombstones` (Daftar Tolak), and `client.ts` sidebar entries.
- [ ] Tests in `src/features/memokit/core.test.ts`.

Exit: Owner can store, search (FTS5), edit, pin, and forget memories with privacy filtering and tombstone enforcement in web UI and API. Tests: `TC-01`, `TC-02`, `TC-03`, `TC-04`.

### 2. Hybrid semantic search (Workers AI + Vectorize + RRF) and MCP tools

Plugin: `src/features/memokit/` (reusing `usecase/feedback` & `usecase/sapabot` `vectors.ts`/`semantic.ts` pattern and starter `src/features/mcp/` + `src/features/notes/tools.ts`)

- [ ] `vectors.ts`: Workers AI (`@cf/google/embeddinggemma-2`, 256d) + Vectorize wrapper with `user_id`/`space_id`/`entity_type` metadata and `setVectorStoreDouble` for tests.
- [ ] `semantic.ts`: RRF fusion (`k=60`) + pin/importance/salience/decay boost + automatic FTS5 fallback + batched `syncVectors` (deletes first, then upserts).
- [ ] API routes: `POST /api/memokit/recall` and `POST /api/memokit/sync` + semantic status endpoint.
- [ ] `tools.ts`: MCP tools (`memokit.recall`, `memokit.search`, `memokit.get`, `memokit.list`, `memokit.stats`, `memokit.remember`, `memokit.update`, `memokit.forget`, `memokit.tombstone_remove`) with `<memokit-stored-data>` fencing and tag escaping.
- [ ] Update `/app` search bar to show *Hibrida* vs *Kata kunci* mode and vector sync status.
- [ ] Tests in `src/features/memokit/semantic-mcp.test.ts`.

Exit: AI agents connect via `/mcp` (OAuth) to remember and recall memories with hybrid RRF ranking, FTS5 fallback, and fenced read output. Tests: `TC-05`, `TC-06`, `TC-07`, `TC-12`.

### 3. Spaces and knowledge documents with wikilinks

Plugin: `src/features/memokit/`

- [ ] Migration `memokit_0002_docs`: `mk_documents`, `mk_doc_chunks`, `mk_doc_chunks_fts`, `mk_doc_links`.
- [ ] `chunker.ts`: Markdown heading/paragraph splitter + `[[doc-slug]]` wikilink extractor.
- [ ] `server.ts` + `plugin.ts`: Spaces CRUD (`memokitListSpaces`, `memokitSaveSpace`, `memokitDeleteSpace`) and Documents CRUD (`memokitListDocs`, `memokitGetDoc`, `memokitSaveDoc`, `memokitDeleteDoc`) with automatic chunk FTS5 + vector queue updates and bidirectional `mk_doc_links` sync.
- [ ] API routes under `routes/api/memokit/spaces/` and `routes/api/memokit/docs/`, plus MCP tools (`memokit.space_list`, `memokit.space_create`, `memokit.doc_get`, `memokit.doc_list`, `memokit.doc_save`).
- [ ] Web UI: `/app/spaces` (space manager + filter on `/app`), `/app/docs` and `/app/docs/[slug]` (Markdown editor, preview, linked memories panel).
- [ ] Tests in `src/features/memokit/spaces-docs.test.ts`.

Exit: Owner and MCP agents organize memories into spaces and manage searchable Markdown documents with bidirectional `[[slug]]` links. Tests: `TC-08`, `TC-09`.

### 4. Relationship graph and time-travel

Plugin: `src/features/memokit/`

- [ ] Migration `memokit_0003_edges`: `mk_edges`.
- [ ] `server.ts` + `plugin.ts`: edge CRUD (`memokitCreateEdge`, `memokitDeleteEdge`, `memokitGetGraph`) with atomic `supersedes` (`valid_to` + `superseded_by`), backlinks, and `at` time-travel filter in `recall`/`list`.
- [ ] API routes under `routes/api/memokit/edges/` and MCP tools (`memokit.link`, `memokit.graph`, plus `at` param on `memokit.recall` and `memokit.list`).
- [ ] Web UI: Relations panel in Memory `DetailDrawer`, time-travel date filter on `/app`, and `/app/graph` (relations, contradictions, superseded history).
- [ ] Tests in `src/features/memokit/graph-timetravel.test.ts`.

Exit: Owner and MCP agents link memories, supersede outdated facts cleanly, and query point-in-time memory states. Tests: `TC-10`, `TC-11`.

### 5. Maintenance (dream cycle), import/export, and personal HTTP API keys

Plugin: `src/features/memokit/` (reusing `usecase/flowkit` `alarm` pattern and `usecase/sheetapi` `serverApi` + API key pattern)

- [ ] Migration `memokit_0004_ops`: `mk_api_keys` and `mk_maintenance_runs` (both in `rowlessTables`).
- [ ] `alarm` hook + `steps(...)` RPC for background vector sync and scheduled dream cycle (recompute `decay_score`, rebuild `mk_doc_links`, report orphans).
- [ ] JSONL export (`GET /api/memokit/export`) and import (`POST /api/memokit/import`) with validation, deduplication, and tombstone checks.
- [ ] `serverApi` (`/api/v1/memokit`) with personal Bearer API keys (`read` and `write` scopes, SHA-256 hashed, revocable).
- [ ] Web UI: `/app/maintenance` (vector status, manual sync & dream cycle triggers, orphan list, JSONL import/export) and `/app/api-keys` (create, copy once, revoke).
- [ ] Tests in `src/features/memokit/ops-api.test.ts` + full browser check at desktop and 360 px.

Exit: Background maintenance, full JSONL portability, and personal HTTP API keys work end-to-end; all screens verified at desktop and 360 px. Tests: `TC-13`, `TC-14`, `TC-15`, `TC-16`.

### Last. Release

- [ ] Tag a release (`memokit/v0.1.0`) only when the user asks (`websiap-release` skill), after verifying `src/project/installer.json` and running `RELEASE_USECASE=memokit RELEASE_VERSION=0.1.0 bun scripts/release.ts`.

## Later

- Raw capture queue (`memokit.capture`) + scheduled LLM fact extraction (using configurable provider in admin settings, reusing `usecase/ai-agent-meal-helper` / `usecase/feedback` pattern).
- Automatic cosine `similar_to` edge discovery during dream cycle.
- Optional lightweight CLI wrapper (`npx` / `bunx`) talking to `/api/v1/memokit`.

## Progress log

- 2026-12-18: created branch `usecase/memokit` in worktree `../websiap-starterkit-memokit`, ran `bun run init-project memokit` (`MemokitDb`), drafted `AGENTS.project.md`, `docs/memokit/SPEC.md`, `docs/memokit/PLAN.md`, and `docs/memokit/HANDOFF.md` (user).
