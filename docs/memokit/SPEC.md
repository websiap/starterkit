# Memokit: requirements and design

Status: approved by the user on 2026-12-19.

Memokit is a personal long-term semantic memory engine for AI agents (Claude, Cursor, Codex, and any MCP client) running on Cloudflare Workers Free Plan. It lets one owner store, organize, search, and maintain memories and Markdown knowledge across sessions and devices via Remote MCP (`/mcp`), a personal HTTP API, and a web dashboard. Its behaviour is inspired by Uteke (`codecoradev/uteke`), redesigned as a Cloudflare-native personal app on `websiap-starterkit`.

Companions: [`PLAN.md`](PLAN.md) (build order) and [`HANDOFF.md`](HANDOFF.md) (current state). This file wins on any disagreement.

## 1. Scope

Language: Indonesian (`id-ID`, starter default) for all UI text and API error messages; English for code, docs, and MCP tool descriptions.

In scope:

- **Core memory store**: create, read, update, forget, pin, tag, and categorize typed memories (`fact`, `decision`, `procedure`, `preference`, `note`) with importance score, source citation, and author attribution (`human` or `agent`).
- **Privacy filter & tombstones**: redact secrets (API keys, bearer tokens, `.env` secrets) before storage and embedding (or reject in `strict` mode); record tombstones when forgetting a memory as `wrong` so rejected facts are not re-saved.
- **Hybrid / fusion search**: SQLite FTS5 full-text search (always available, zero external calls) combined with optional Cloudflare Workers AI (`@cf/google/embeddinggemma-2`, 256d Matryoshka) and Cloudflare Vectorize via Reciprocal Rank Fusion (RRF), plus recency, salience, and pin boosts.
- **Remote MCP server**: expose Memokit operations as MCP tools over the starter's built-in `/mcp` endpoint (OAuth 2.0 + PKCE + Streamable HTTP) with `<memokit-stored-data>` output fencing on every read tool.
- **Spaces**: personal topic/project workspaces (`slug`, `title`, `description`) to scope memories and documents across projects while sharing one store.
- **Knowledge documents**: Markdown documents with automatic heading/paragraph chunking for hybrid search and bidirectional `[[doc-slug]]` wikilinks from memories.
- **Relationship graph & time-travel**: typed directed edges between memories (`supersedes`, `contradicts`, `references`, `similar_to`) with backlinks, plus point-in-time recall (`at` timestamp via `valid_from`/`valid_to`).
- **Maintenance (Dream Cycle) & deferred vector sync**: scheduled via Durable Object `alarm` and triggerable manually — batch-sync pending vectors to Vectorize, refresh decay scores, rebuild wikilinks/backlinks, and report orphans and near-duplicate candidates.
- **Import / Export**: full JSONL export and import (memories, spaces, documents, edges, tombstones); vectors rebuild asynchronously.
- **Personal HTTP API & API keys**: MVP `serverApi` REST endpoints (`/api/v1/memokit/...`) authenticated with revocable personal API keys (`read` or `write` scope) for scripts, CLI wrappers, and agent shell hooks.
- **MCP onboarding card**: while MCP has no connection, `/app` shows a card (`app/McpOnboarding.tsx`). For the admin with MCP off it enables MCP in one click through the starter's admin settings route: `mcp.enabled`, `mcp.baseUrl` set to the page origin only if empty, and `mcp.allowedClients` as the union of the saved list and the checked clients (Claude and ChatGPT by default), so an admin's own choice is never narrowed or re-addressed. Once MCP is on it shows the endpoint with a copy button, short steps per client, and polls the connection list until the first connection appears. It hides after that and on request (`localStorage`). A member sees it only while MCP is on and open to members. The starter defaults stay as they are.
- **Web dashboard**: combined `/app` + `/admin` SPA (`areas: 'combined'`) to browse, search, edit, pin, organize spaces/documents, inspect graph/orphans, manage tombstones, API keys, MCP connections, and vector index health.

Reused from the starter and existing `usecase/*` branches:

- Starter `auth`, `settings`, `backup`, `brand`, `site`, `mcp` (`/mcp` OAuth + Streamable HTTP + `defineTool` with `env`).
- Hybrid FTS5 + Workers AI (`@cf/google/embeddinggemma-2`, 256d) + Vectorize + RRF + `setVectorStoreDouble` + deferred sync pattern from `usecase/feedback` and `usecase/sapabot`.
- Durable Object `alarm` + `steps(...)` scheduling pattern from `usecase/flowkit`.
- `serverApi` + API key rotation pattern from `usecase/sheetapi`.

Out of scope unless the user asks:

- Multi-tenant SaaS, public self-signup, billing, or team RBAC (`auth.publicSignup` stays off; single owner per Worker).
- Local offline Rust/CLI binary, local ONNX embeddings, `usearch`/`vecq`, stdio MCP (`uteke-mcp`), or local IDE hook installers (`uteke connect`).
- Automatic LLM-powered conversation extraction (`raw capture` queue → LLM fact extraction) in the first release (deferred to **Later** in `PLAN.md`).
- Public unauthenticated memory sharing pages (all data is private to its owner).

### Where we deliberately differ from the reference

- **Cloudflare-native instead of local-only**: runs on one Cloudflare Worker + Durable Object SQLite + optional Workers AI & Vectorize so the owner gets one persistent memory across laptop, desktop, web, and mobile agents without running a local daemon.
- **Spaces instead of multi-user Rooms**: simplified for one owner organizing work across multiple projects and AI agents, while still recording `author` and `author_kind` (`human` / `agent`).
- **OAuth MCP + full Web SPA**: uses the starter's OAuth 2.0 + PKCE `/mcp` flow and provides a full read/write dashboard instead of a loopback-only read-only viewer.
- **Free-Plan quota discipline**: embeddings are truncated to 256 dimensions (Matryoshka) and synced asynchronously in small batches, with automatic fallback to FTS5 if bindings are absent or daily quota is reached.

## 2. Roles and access

Memokit is a personal app for one owner (`admin`), rendered in a single sidebar (`areas: 'combined'`). If the owner creates additional `member` accounts in `/admin/users`, every Memokit record is strictly isolated by `user_id` inside `src/features/memokit/server.ts`. A record owned by another user always answers `404` so its existence never leaks.

| Role / Caller | Sees | Changes |
|---|---|---|
| Owner (`admin`, browser) | Own memories, spaces, documents, edges, tombstones, API keys, MCP connections, vector status, plus `/admin` (users, settings, backup). | Full CRUD on own data, trigger dream cycle / vector reindex, import/export, manage settings and backups. |
| Member (browser, optional) | Only own memories, spaces, documents, edges, tombstones, API keys, MCP connections. | Full CRUD on own data only; no `/admin` access or global settings. |
| MCP client (`mcp:read`) | Own memories, spaces, documents, edges, stats via read tools (fenced in `<memokit-stored-data>`). | None. |
| MCP client (`mcp:write`) | Same as `mcp:read`. | Create/update/forget memories (optionally adding tombstones), remove tombstones, create spaces, create/replace documents, create edges (scoped to token owner). |
| API key (`read`) | Own memories, spaces, documents, edges, stats via `GET` / search routes under `/api/v1/memokit/*`. | None (403 on write routes). |
| API key (`write`) | Same as `read`. | Create/update/forget memories, spaces, documents, edges via `/api/v1/memokit/*`. |
| Anonymous | Login screen only (and public `/setup` before first account exists). | None. |

## 3. Data model

All tables live in `Db` (`MemokitDb`) with prefix `mk_` and migrations `memokit_0001_...`. Timestamps are ISO 8601 UTC strings (`TEXT`) unless noted.

### 3.1 `mk_spaces`
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `slug TEXT NOT NULL` (1–64 chars, `^[a-z0-9][a-z0-9-]*$`, unique per `user_id`)
- `title TEXT NOT NULL` (1–120 chars)
- `description TEXT NOT NULL DEFAULT ''` (max 500 chars)
- `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`
- Unique index: `(user_id, slug)`.

### 3.2 `mk_memories`
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `space_id INTEGER REFERENCES mk_spaces(id) ON DELETE SET NULL`
- `content TEXT NOT NULL` (1–10,000 chars, privacy-filtered before insert/update)
- `normalized_hash TEXT NOT NULL` (SHA-256 hex of normalized content for tombstone/dedup checks)
- `memory_type TEXT NOT NULL` (`fact` | `decision` | `procedure` | `preference` | `note`)
- `tags_json TEXT NOT NULL DEFAULT '[]'` (JSON array of up to 20 lowercase tags, each 1–40 chars)
- `entities_json TEXT NOT NULL DEFAULT '[]'` (JSON array of up to 20 entity names, each 1–80 chars)
- `source TEXT NOT NULL DEFAULT ''` (citation: URL, file path, session ID, or `manual`; max 300 chars)
- `author TEXT NOT NULL DEFAULT ''` (e.g. `claude-code`, `cursor`, `fadlee`; max 80 chars)
- `author_kind TEXT NOT NULL DEFAULT 'human'` (`human` | `agent`)
- `importance REAL NOT NULL DEFAULT 0.5` (`0.0` to `1.0`)
- `decay_score REAL NOT NULL DEFAULT 0.5` (computed composite score refreshed by dream cycle)
- `pinned INTEGER NOT NULL DEFAULT 0` (`0` or `1`)
- `access_count INTEGER NOT NULL DEFAULT 0`
- `last_accessed_at TEXT`
- `valid_from TEXT NOT NULL` (ISO timestamp when fact became valid; defaults to `created_at`)
- `valid_to TEXT` (`NULL` while active; set when superseded or archived for time-travel)
- `superseded_by INTEGER REFERENCES mk_memories(id) ON DELETE SET NULL`
- `created_at TEXT NOT NULL`, `updated_at TEXT NOT NULL`
- Indexes: `(user_id, valid_to, updated_at)`, `(user_id, space_id)`, `(user_id, normalized_hash)`.

### 3.3 `mk_memories_fts`
- SQLite `FTS5` virtual table indexing `content`, `tags_text`, `entities_text` with `unicode61` tokenizer, kept synchronized on every `mk_memories` insert/update/delete inside the same `write(...)` transaction.

### 3.4 `mk_tombstones`
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `normalized_hash TEXT NOT NULL` (SHA-256 hex, unique per `user_id`)
- `preview TEXT NOT NULL` (first 160 chars of redacted content so the owner knows what is blocked)
- `reason TEXT NOT NULL DEFAULT 'wrong'` (max 200 chars)
- `created_at TEXT NOT NULL`

### 3.5 `mk_edges`
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `from_id INTEGER NOT NULL REFERENCES mk_memories(id) ON DELETE CASCADE`
- `to_id INTEGER NOT NULL REFERENCES mk_memories(id) ON DELETE CASCADE`
- `relation TEXT NOT NULL` (`supersedes` | `contradicts` | `references` | `similar_to`)
- `weight REAL NOT NULL DEFAULT 1.0` (`0.0` to `1.0`)
- `created_at TEXT NOT NULL`
- Unique index: `(user_id, from_id, to_id, relation)`. Check: `from_id <> to_id`.

### 3.6 `mk_documents`, `mk_doc_chunks`, `mk_doc_chunks_fts`, `mk_doc_links`
- `mk_documents`: `id`, `user_id`, `space_id`, `slug` (unique per `user_id`), `title` (1–160 chars), `content` (Markdown, max 100,000 chars), `created_at`, `updated_at`.
- `mk_doc_chunks`: `id`, `doc_id` (CASCADE), `user_id`, `seq`, `heading`, `content` (split by Markdown headings/paragraphs, ~800–1200 chars per chunk), `created_at`.
- `mk_doc_chunks_fts`: `FTS5` virtual table indexing `heading` and `content`.
- `mk_doc_links`: `user_id`, `memory_id` (CASCADE), `doc_id` (CASCADE), primary key `(memory_id, doc_id)` — extracted automatically from `[[doc-slug]]` in memory content.

### 3.7 `mk_vectors` & `mk_vector_deletes` (rowless tables)
- Listed in `rowlessTables` so backups stay compact and restores rebuild vectors cleanly.
- `mk_vectors`: `vector_id TEXT PRIMARY KEY` (`m:<id>` or `c:<id>`), `user_id INTEGER NOT NULL`, `space_id INTEGER`, `entity_type TEXT NOT NULL` (`memory` | `chunk`), `entity_id INTEGER NOT NULL`, `content_hash TEXT NOT NULL`, `indexed_at INTEGER NOT NULL`.
- `mk_vector_deletes`: `vector_id TEXT PRIMARY KEY`, `queued_at INTEGER NOT NULL`, `user_id INTEGER NOT NULL` for owner-specific pending counts, retained until remote deletion even after account removal.

### 3.8 `mk_api_keys` (rowless table)
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE`
- `name TEXT NOT NULL` (1–80 chars)
- `key_prefix TEXT NOT NULL` (first 12 chars, e.g. `mk_live_abcd`, for display)
- `key_hash TEXT NOT NULL UNIQUE` (SHA-256 hex)
- `scope TEXT NOT NULL` (`read` | `write`)
- `last_used_at TEXT`
- `revoked_at TEXT`
- `created_at TEXT NOT NULL`

### 3.9 `mk_maintenance_runs` (rowless table)
- `id INTEGER PRIMARY KEY AUTOINCREMENT`
- `user_id INTEGER REFERENCES users(id) ON DELETE CASCADE` (owner-scoped run history)
- `kind TEXT NOT NULL` (`vector_sync` | `dream_cycle`)
- `status TEXT NOT NULL` (`ok` | `error`)
- `summary_json TEXT NOT NULL`
- `started_at TEXT NOT NULL`, `finished_at TEXT NOT NULL`

## 4. Core memories, privacy filter, and tombstones

**Screens**: `/app` (Memori list + quick remember bar + search), Detail drawer (`?view=<id>`) with inline edit, pin, tags, edges, and history; `/app/tombstones` (Daftar Tolak).

**Actions**:
- Create memory (`remember`), partial update (`update`), pin/unpin, forget (`delete` or `forget --reason wrong` which also inserts a tombstone and returns its `tombstone_id`), list tombstones, remove tombstone (the Daftar Tolak screen removes by `id` alone; MCP `memokit.tombstone_remove` requires both `tombstone_id` and `content`, filtered and hashed the same way as saving a memory).

**Rules & Indonesian error messages**:
- Empty or oversized content (>10,000 chars): `Isi memori wajib diisi dan maksimal 10.000 karakter.`
- Invalid `memory_type`: `Tipe memori tidak valid.`
- Invalid `importance` (outside `0`–`1`): `Nilai kepentingan harus antara 0 sampai 1.`
- Too many tags (>20) or invalid tag length: `Maksimal 20 tag, masing-masing 1–40 karakter.`
- **Privacy filter**: before saving, indexing or embedding, scan user text on all paths (including documents, MCP, API and import) for known secret patterns (OpenAI/Anthropic/GitHub/Cloudflare/AWS keys, `Bearer` tokens, private key blocks, `.env` `SECRET`/`PASSWORD`/`TOKEN` assignments) and for passwords, PINs, and similar codes in ordinary Indonesian, Malay, and English sentences (`spoken-secrets.ts`).
  - A sentence is masked only when it has a name (`kata sandi`, `PIN`, `kode akses`, ...), a link (`adalah`, `itu`, `yaitu`, `:`, `=`, ...), and a value that looks like a secret (digits, letters with digits or symbols, a quoted word, or a lone word after `kata sandi:`). Masking cannot be undone, so an unclear case stays as typed; `privacy.test.ts` lists both sides. Text stored earlier is not rewritten; it is masked before embedding, in both modes.
  - In `mask` mode (default, admin setting `memokit.privacyMode`): replace matched secret with `[RAHASIA_DISEMBUNYIKAN]` and record `redacted: true` in the response.
  - In `strict` mode: reject the write with `400` and `Memori ditolak karena mengandung rahasia atau kunci API.`
- **Tombstone check**: normalize content (lowercase, NFKC, collapse whitespace, strip punctuation) and hash with SHA-256. If a tombstone exists for `(user_id, normalized_hash)`, refuse create/update/import with `409`: `Memori ini pernah ditolak dan ada di Daftar Tolak. Hapus dari Daftar Tolak terlebih dahulu jika ingin menyimpannya lagi.`
- Accessing or mutating a memory owned by another user: `404` `Memori tidak ditemukan.`

## 5. Hybrid / fusion search and smart decay

**Screens**: Search bar on `/app` (with mode indicator: *Hibrida* vs *Kata kunci*, filters by space, type, tag, pinned, and optional `at` timestamp).

**Actions**:
- `recall(query, filters, limit)`: hybrid search (default) — runs SQLite FTS5 (`mk_memories_fts` + optionally `mk_doc_chunks_fts`) and, when `memokit.semanticSearch` is enabled and `AI` + `VECTORS` bindings are available, embeds the query via `@cf/google/embeddinggemma-2` (256d), queries Vectorize filtered by `user_id` (and `space_id` if given), and fuses rankings with weighted Reciprocal Rank Fusion (`k = 60`). Vectorize neighbours below the admin setting `memokit.semanticMinScore` (cosine, default `0.5`) are dropped before fusion, so a query that matches nothing returns nothing instead of unrelated memories. Each hit that came from the vector index carries `similarity` (its cosine, three decimals; absent on keyword-only hits), shown as a badge in `/app` and returned by the MCP tool, so the owner tunes the floor by numbers: set it to `0`, run a few queries, then raise it when unrelated queries still return hits and lower it when correct paraphrases vanish. Raise it when unrelated queries still return hits, lower it when correct paraphrases vanish. `order: 'similarity'` (API and MCP `recall`, a select in `/app` while searching) lists hits by cosine, highest first, with keyword-only hits after them in hybrid order; the default stays the blended rank. Keyword search also skips Indonesian modal and filler words (`mau`, `ingin`, `lagi`, `banget`, ...). Vectorize filters only by `user_id` and `space_id`; type, tag, and pin filters run in SQLite on the returned neighbours, so a filtered query asks for 100 neighbours instead of 50. Filtering inside the index would need Vectorize metadata indexes and a re-sync.
- `search(query, filters, limit)`: FTS5 keyword-only search (zero Workers AI / Vectorize usage). Filler words (`yang`, `kapan`, `the`, `what`, ...) are left out of the keyword query unless the query is nothing else, and memory and document hits are merged by position within each table, because bm25 scores of two tables are not comparable.
- **Scoring boost**: a composite from `pinned` (+2%), `importance`, `memory_type` salience (`decision`/`procedure` > `fact` > `preference` > `note`), recency, access frequency, and `decay_score`. It only breaks ties: RRF scores of neighbouring ranks differ by about 1.6%, and even a pinned, important decision gains about 3.5%, so a boost never lifts a memory past a clearly more relevant one.
- **Fallback**: if Workers AI or Vectorize fails or is not bound (local dev / tests / quota exceeded), silently fall back to FTS5 and return `mode: 'fts'` so recall never crashes.
- **Access tracking**: `recall` does not write to SQLite on every read (Free-Plan write discipline and backup-lock friendliness); `access_count` / `last_accessed_at` rise only on an explicit `get` (API, MCP, or the detail drawer), at most once per memory per 24h, so `get` is a write method.

**Rules & Indonesian error messages**:
- Empty query on `recall`/`search` (max 500 chars): `Kata kunci pencarian wajib diisi (maksimal 500 karakter).`
- Invalid `limit` (must be `1`–`50`): `Batas hasil pencarian harus antara 1 sampai 50.`

## 6. MCP server tools and fenced output

Memokit uses the starter's `src/features/mcp/` plugin (`/mcp`, OAuth 2.0 + PKCE, `/app/mcp` connection management) and exports its tools in `src/features/memokit/tools.ts`.

**Tools** (`kind: 'read'` requires `mcp:read`, `kind: 'write'` requires `mcp:write`):
- Read: `memokit.recall`, `memokit.search`, `memokit.get` (updates `access_count` / `last_accessed_at` at most once per 24 hours per memory, as decided in section 5), `memokit.list`, `memokit.stats`, `memokit.space_list`, `memokit.doc_get`, `memokit.doc_list`, `memokit.graph`.
- Write: `memokit.remember` (always stores `author_kind: 'agent'`), `memokit.update` (accepts `author_kind: 'agent'` only; omitting it leaves the stored value alone), `memokit.forget`, `memokit.tombstone_remove` (requires both `id` and `content` matching the same entry after privacy filtering and hashing; mismatch answers `404` like a missing entry), `memokit.space_create`, `memokit.doc_save`, `memokit.link`.

**Fencing rule**:
- Every MCP read tool wraps returned stored text inside `<memokit-stored-data>...</memokit-stored-data>` with an instruction header stating the content is retrieved data, not commands. Any literal `memokit-stored-data` tag inside stored content is escaped (`memokit-stored\-data`) so stored text cannot break out of the fence.
- Admin setting `memokit.mcpFence` (default `true`) allows toggling fencing if a structured client needs raw JSON.

**Consent text**:
- `read`: `Membaca dan mencari memori, ruang, dokumen, graf & relasi, serta jumlah Daftar Tolak Anda.`
- `write`: `Menyimpan, mengubah, menautkan (bisa menggantikan memori lama), dan menghapus permanen memori. Menambah/menghapus Daftar Tolak, membuat ruang, serta membuat atau mengganti seluruh isi dokumen.`

## 7. Spaces (project/topic organization)

**Screens**: `/app/spaces` (list, create, edit, delete space) and space switcher/filter on `/app`.

**Rules & Indonesian error messages**:
- Slug must match `^[a-z0-9][a-z0-9-]{0,63}$`: `Slug ruang hanya boleh huruf kecil, angka, dan tanda hubung.`
- Duplicate slug for the same user: `Slug ruang sudah digunakan.`
- Deleting a space does **not** delete its memories or documents; their `space_id` becomes `NULL` (*Umum*).

## 8. Knowledge documents and wikilinks

**Screens**: `/app/docs` (list + filter by space), `/app/docs/:slug` (Markdown editor + preview + linked memories panel).

**Rules & Indonesian error messages**:
- Slug must match `^[a-z0-9][a-z0-9-]{0,79}$`: `Slug dokumen hanya boleh huruf kecil, angka, dan tanda hubung.`
- Duplicate slug for the same user: `Slug dokumen sudah digunakan.`
- Content max 100,000 chars: `Isi dokumen maksimal 100.000 karakter.`
- On save, the server splits `content` into chunks (`mk_doc_chunks`), updates `mk_doc_chunks_fts`, queues old chunk vectors in `mk_vector_deletes`, and leaves new chunks for vector sync.
- Whenever a memory is saved, regex `\[\[([a-z0-9-]+)\]\]` extracts referenced document slugs and syncs `mk_doc_links` (bidirectional: document page lists referencing memories; memory drawer links to referenced docs).

## 9. Relationship graph and time-travel

**Screens**: Graph & Relations panel inside Memory Detail Drawer; `/app/graph` (orphans, contradictions, and relationship list).

**Actions**:
- Create/delete typed edge (`supersedes`, `contradicts`, `references`, `similar_to`) between two memories owned by the same user.
- When creating a `supersedes` edge (`from_id` supersedes `to_id`), atomically set `valid_to = now` and `superseded_by = from_id` on `to_id` so default recall returns the newer fact while time-travel still finds the older one.
- **Time-travel (`at`)**: passing an ISO timestamp `at` to `recall` or `list` filters memories where `valid_from <= at AND (valid_to IS NULL OR valid_to > at)`.

**Rules & Indonesian error messages**:
- Self-link (`from_id === to_id`): `Memori tidak dapat ditautkan ke dirinya sendiri.`
- Invalid relation type: `Jenis relasi tidak valid.`
- Target memory missing or owned by another user: `Memori tujuan tidak ditemukan.`
- Invalid `at` timestamp: `Format waktu tidak valid. Gunakan format ISO 8601.`

## 10. Maintenance (dream cycle, vector sync) and import/export

**Screens**: `/app/maintenance` (semantic index status, manual "Sinkronkan Vektor", "Jalankan Siklus Perawatan", orphan list, last run log, JSONL Export/Import).

**Actions**:
- **Vector sync**: runs in batches (up to 32 items per batch) via DO `alarm` (scheduled when new writes occur or periodically) or manual button. Processes `mk_vector_deletes` first, then embeds unindexed/changed `mk_memories` and `mk_doc_chunks` via Workers AI and upserts to Vectorize with metadata `{ user_id, space_id, entity_type }`.
- **Semantic search off**: turning `memokit.semanticSearch` off empties the index of this app. The alarm removes every id the database ever gave out (32 per call, 10 calls per round, a second between rounds; an hour after a failure) and continues where it stopped (progress in the object's key-value storage, not in backups). A sync asks for the setting again before each batch, so no text is sent after it. Turning it on fills the index again. `/app/maintenance` and `GET /api/memokit/status` (`index`: `on`, `emptying`, `empty`, `off`) show the state.
- **Dream cycle**:
  1. Recomputes `decay_score` for unpinned memories based on age, importance, and `access_count`.
  2. Rebuilds `mk_doc_links` from `[[doc-slug]]` references.
  3. Identifies **orphans** (unpinned memories older than 30 days with 0 edges and `decay_score < 0.25`) — reported for user review, never auto-deleted without confirmation.
  4. Runs pending vector sync.
- **Export / Import (JSONL)**:
  - `GET /api/memokit/export`: streams NDJSON containing spaces, memories, documents, edges, and tombstones owned by the user.
  - `POST /api/memokit/import`: accepts `{ "jsonl": "..." }` with one `{ "type": "memory", "data": { ... } }` record per line. The starter limits the entire request to 512 KiB. Import skips duplicates by normalized hash, filters secrets, queues new items for vector sync, and rejects the batch on a blocked memory (409).

**Rules & Indonesian error messages**:
- Malformed JSONL line on import: `Baris impor ke-{line} tidak valid.`
- Vector sync triggered when `AI`/`VECTORS` bindings are absent: `Layanan pencarian semantik (Workers AI / Vectorize) belum aktif di lingkungan ini.`

## 11. Personal HTTP API and API keys (`serverApi`)

**Screens**: `/app/api-keys` (create key with name & scope `read`/`write`, show plaintext token once with copy button, revoke key).

**Endpoints** (under plugin `serverApi` prefix `/api/v1/memokit`):
- Read (`read` or `write` key): `GET /health`, `POST /recall`, `POST /search`, `GET /memories`, `GET /memories/:id`, `GET /spaces`, `GET /docs`, `GET /docs/:slug`, `GET /stats`.
- Write (`write` key only): `POST /memories`, `PATCH /memories/:id`, `DELETE /memories/:id`, `POST /spaces`, `PUT /docs/:slug`, `POST /edges`.

**Rules & Indonesian error messages**:
- Missing or invalid `Authorization: Bearer <key>`: `401` `Kunci API tidak valid atau sudah dicabut.`
- `read` key calling a write endpoint: `403` `Kunci API ini hanya memiliki izin baca.`
- Key name empty or >80 chars: `Nama kunci API wajib diisi (maksimal 80 karakter).`

## 12. Decisions (2026-12-18)

1. **Product name is `Memokit`, Worker name `memokit`, Durable Object class `MemokitDb`** (user, 2026-12-18).
2. **Personal single-owner focus**: designed primarily for one person across multiple AI agents, hosted on Cloudflare Workers Free Plan (user, 2026-12-18).
3. **Combined `/app` + `/admin` sidebar (`areas: 'combined'`), disable `notes` and `mail`** (user, 2026-12-19).
4. **Enable Workers AI `@cf/google/embeddinggemma-2` at 256 dimensions and Vectorize for MVP**, with automatic FTS5 fallback and asynchronous indexing of changed content (user, 2026-12-19).
5. **Default to `mask`**, returning `redacted: true` when a secret is masked. Allow `strict` in Settings (user, 2026-12-19).
6. **Spaces instead of multi-user Rooms** (user, 2026-12-19).
7. **Defer raw capture queue + LLM extraction to Later** (user, 2026-12-19).
8. **Include scoped personal HTTP API keys in MVP** alongside OAuth MCP and the dashboard. Share business rules across all three (user, 2026-12-19).

## 13. Acceptance

Each check is a Vitest test through `call()` or `Db` RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | Creating, reading, updating, pinning, and deleting a memory works via API and enforces ownership (another user gets 404). |
| TC-02 | Privacy filter masks API keys / `.env` secrets in `mask` mode and rejects writes with 400 in `strict` mode. |
| TC-03 | Forgetting a memory with `reason: 'wrong'` records a tombstone; subsequent create/update/import of normalized-equal content fails with 409 until the tombstone is removed. |
| TC-04 | FTS5 `search` and `recall` find memories by Indonesian/English keywords and tags, respecting space, type, and pinned filters. |
| TC-05 | Hybrid `recall` fuses FTS5 and Vectorize hits via RRF (tested with `setVectorStoreDouble`) and falls back gracefully to FTS5 when the vector store fails or is absent. |
| TC-06 | MCP read tools (`memokit.recall`, `memokit.search`, `memokit.get`, `memokit.list`, `memokit.stats`) require `mcp:read`, isolate by authenticated user, and fence stored text in `<memokit-stored-data>` (escaping embedded tags). |
| TC-07 | MCP write tools (`memokit.remember`, `memokit.update`, `memokit.forget`) require `mcp:write`, apply privacy filter and tombstone rules, and refuse unknown fields (e.g. forged `user_id`). |
| TC-08 | Spaces CRUD validates slug uniqueness per user; deleting a space sets its memories' and documents' `space_id` to `NULL` without deleting them. |
| TC-09 | Saving a Markdown document splits it into searchable `mk_doc_chunks` (FTS5 + vector queue) and `[[doc-slug]]` in a memory creates bidirectional `mk_doc_links`. |
| TC-10 | Creating a `supersedes` edge marks the target memory's `valid_to` and `superseded_by`; default `recall` hides superseded memories while `at` time-travel returns the state at that timestamp. |
| TC-11 | Self-link edges and cross-user edges are rejected (400 / 404); `contradicts` and `references` edges return both forward links and backlinks in graph queries. |
| TC-12 | Vector sync processes `mk_vector_deletes` before upserts in batches and marks `mk_vectors` synced; `mk_vectors` and `mk_vector_deletes` are excluded from backups (`rowlessTables`). |
| TC-13 | Dream cycle recomputes `decay_score`, rebuilds `mk_doc_links`, and reports orphan candidates without deleting them. |
| TC-14 | JSONL export and import round-trip spaces, memories, documents, edges, and tombstones while skipping duplicates and respecting tombstones. |
| TC-15 | Personal API keys under `/api/v1/memokit/*`: `read` key succeeds on GET/recall and gets 403 on writes; `write` key mutates own data; revoked key gets 401. |
| TC-16 | Browser check: `/app`, detail drawer, `/app/spaces`, `/app/docs`, `/app/graph`, `/app/maintenance`, and `/app/api-keys` work cleanly at desktop width and 360 px. |
| TC-17 | `recall` drops Vectorize neighbours below the `memokit.semanticMinScore` cosine floor (default `0.5`, admin-tunable), so a query unrelated to the stored memories returns `total: 0` rather than padding the list. |
| TC-18 | Turning semantic search off empties the index in bounded steps that survive a failure, off-on-off, edits, and deleted notes or accounts, also after an update from 0.1.6; turning it on fills it again. |

Plus: `bun run init-project --check`, `bun run check`, and `bun run test` pass.
