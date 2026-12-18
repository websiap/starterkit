# Project notes: Memokit

Rules for agents working on `memokit`, on top of `AGENTS.md` (which comes from the starter and is never edited here). Keep this file short: domain terms, project rules, and decisions an agent would otherwise get wrong.

## Reading order

1. `docs/memokit/HANDOFF.md`: where the work stands and what is next.
2. This file.
3. `docs/memokit/SPEC.md`: what the app does. It wins over the prototypes and `spec-interactive.html`.
4. `docs/memokit/PLAN.md`: build order, step status, and the log.

## Reference product

Memokit is inspired by **Uteke** (`codecoradev/uteke`), adapted into a personal, cloud-hosted semantic memory engine on Cloudflare Workers. Follow its high-level behaviour (hybrid vector + FTS5 RRF recall, typed memories, tombstones, spaces, documents with `[[wikilink]]`, relationship graph, time-travel, privacy secret masking, fenced MCP output, dream cycle) — never copy its source code, text, or images.

## Domain terms

One name per concept, in code and in the UI.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| `memory` | Memori | Single stored fact, decision, preference, or procedure with metadata and optional vector embedding. |
| `space` | Ruang | Personal workspace/topic grouping memories and documents (e.g. `kerja`, `proyek-a`, `pribadi`). |
| `document` | Dokumen | Longer Markdown knowledge note split into searchable chunks and linked via `[[slug]]`. |
| `edge` | Relasi | Typed directed link between two memories (`supersedes`, `contradicts`, `references`, `similar_to`). |
| `tombstone` | Daftar Tolak | Normalized hash of a rejected/wrong memory value that write paths refuse to store again. |
| `dreamCycle` | Siklus Perawatan | Maintenance pass: sync vectors, refresh decay scores, rebuild backlinks, detect orphans & duplicates. |
| `apiKey` | Kunci API | Personal Bearer token (`read` or `write` scope) for calling Memokit's HTTP API outside OAuth MCP. |

## Project rules

- All Memokit code lives in `src/features/memokit/` (migrations `memokit_0001_...`, tables `mk_*`, `Db` RPC methods `memokit*`).
- Access and ownership (`user_id`) are enforced inside the Durable Object (`src/features/memokit/server.ts`); any record belonging to another user answers 404.
- Dates and timestamps are ISO 8601 UTC strings (`YYYY-MM-DDTHH:mm:ss.sssZ`) or Unix ms where noted in SPEC; never store locale-formatted date strings.
- A rule that reads then writes runs inside one `write(...)` RPC method, with no `await` between the check and the write.
- Workers AI and Vectorize calls run outside the Durable Object write lock (in the Worker or inside `steps(...)` / `alarm`), with automatic fallback to SQLite FTS5 when bindings are unavailable (local dev, tests, or quota exhaustion).
- Every MCP read tool wraps stored text in `<memokit-stored-data>` fencing so AI agents treat recalled text as data, not instructions.
- Privacy filtering runs on every write path before persistence and before embedding.
- Prototypes (`docs/memokit/prototypes/`) and `spec-interactive.html` are in Indonesian, like the UI. They show intent; they are not the source of truth.
- Rewrite `docs/memokit/HANDOFF.md` at the end of every session, in the same commit as the work.

## Development

- Starter changes arrive through `bun run sync-main` (or `bun run sync-upstream`); never edit a starter file except those `AGENTS.md` allows.
- Local dev and tests run on SQLite FTS5 by default; vector search tests inject a test double (`setVectorStoreDouble`, same pattern as `usecase/feedback` and `usecase/sapabot`).
- Serve prototypes with `python3 -m http.server -d docs/memokit/prototypes 8080`.
