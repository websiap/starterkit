# Handoff: Memokit

## Where the work stands (2026-12-31)

- Branch `usecase/memokit`, worktree `../websiap-starterkit-memokit`. Released up to `memokit/v0.1.9` (`514567f98`). **v0.1.10 is ready to release: committed locally, not pushed, not tagged, no package kept.** Notes are in `src/project/release-notes.md`; this branch keeps no version number elsewhere.
- v0.1.10 changes (no new migrations; all inside `src/features/memokit/` plus `docs/memokit/SPEC.md` and `src/project/release-notes.md`):
  - `memokit.remember` and `memokit.update` now accept `author_kind: 'agent'` only (rejecting `'human'`). `memokit.remember` always stores `'agent'`; `memokit.update` leaves the stored `author_kind` unchanged unless `'agent'` is sent.
  - `memokit.tombstone_remove` now requires both `id` (`tombstone_id` returned by `memokit.forget`) and `content`, prepared through the same validation, privacy filter, and SHA-256 normalization hash as saving a memory before deleting atomically when both match (mismatch answers `404` like a missing entry). The `Daftar Tolak` web screen keeps removing by `id` alone.
  - Corrected MCP tool descriptions in `src/features/memokit/tools.ts` (and updated `docs/memokit/SPEC.md`) to match actual behavior: `memokit.recall`, `memokit.search`, `memokit.list`, `memokit.get` (documents once-per-day `access_count` / `last_accessed_at` update per SPEC section 5), `memokit.stats`, `memokit.remember`, `memokit.update`, `memokit.forget`, `memokit.tombstone_remove`, `memokit.space_create`, `memokit.doc_save`, `memokit.link`, and `memokit.graph` (no document backlinks; `orphans` empty when `id` is supplied).
  - Kept `consent.write` unchanged (still accurate).
  - Noted, unchanged in 0.1.10: personal HTTP API routes (`POST`/`PATCH /api/v1/memokit/memories`) delegate to the session handlers, so Bearer API keys can still default to (on `POST`) or send `author_kind: 'human'`; starter's Google login (`src/features/auth/routes/api/auth/google/[action].ts`) still calls legacy `oauth2/v3/userinfo`.
- **Emptying a real index is still untried** (from 0.1.7). If Vectorize refuses, the app retries every hour (sooner after a save) and goes on where it stopped; notes and documents are not touched, and Perawatan keeps saying that the index is being emptied. Nothing has been tried against a real Vectorize index or Workers AI yet (tests use `setVectorStoreDouble`). In the browser, "emptying" and "empty" on `/app/maintenance` were only seen with a mocked status answer.

## Next

- Release v0.1.10 (`websiap-release`) when the user asks: push, wait for checks, build the package, tag.
- Decide whether `/api/v1/memokit/memories` (`POST`/`PATCH`) should keep accepting `author_kind: 'human'` for personal scripts/CLI or be restricted to `'agent'` like MCP.
- After the release, on a test install with real bindings: turn semantic search off and see `/app/maintenance` say the index is empty, then on, and see it fill.
- Calibrate `memokit.semanticMinScore` (default `0.5`, unmeasured) on `test2-memokit` (which still ran v0.1.2 on 2026-12-19): set it to `0`, run unrelated queries and paraphrases, read the similarity badges, and put the floor between them. Baseline of 36 queries on v0.1.2: rank 1 for 58%, top 5 for 92%, MRR 0.72. Test data there: 72 memories (tag `eval-vektor`), document `eval-panduan-onboarding`, space `eval-sandbox`.
- Still open: paraphrases over documents are weak (1 of 3 at rank 1).

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts` (memories and tombstones), `knowledge.ts` (spaces, documents, graph), `semantic.ts` (ranking, sync, emptying, alarm), `ops.ts` (JSONL, keys), `privacy.ts` with `spoken-secrets.ts`, `tools.ts` (MCP tools, `consent`, `CONSENT_WRITE_TOOLS`), `upgrade.test.ts` (0.1.7 → 0.1.8 upgrade verification).
- `src/project/`: combined navigation, settings overrides, binding types, installer metadata, release notes. `home`, `notes`, and `mail` are disabled; `/` and `/admin` lead to `/app`.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys, maintenance runs, and vector state are left out of backups.

## Good to know

- Unclear sentences that stay as typed, on purpose: a plain word after "adalah" ("kata sandi wifi adalah melati"), several words, no link word ("password wifi melati123"), "kata sandi wifi - melati123". Known limit, kept on purpose (decided 2026-12-27): the older rule for `password:`, `token:`, and `secret:` hides the rest of the line, also ordinary text ("password: diganti tiap bulan").
- Filling the index reads all notes of an account per batch of 32, so refilling thousands of notes costs many rows read on the Free Plan (about 1.5 million for 5,000 notes). Emptying does not.
- Real bindings in dev need `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and consume quota. Local search is FTS5 only.
- Do not run `dev` and `preview` together or reset local state.
- JSONL imports: 512 KiB for the whole request; a tombstone conflict aborts the batch.
- Embedding model: `@cf/google/embeddinggemma-2` (256 dimensions, active; replaced deprecated `@cf/google/embeddinggemma-300m`).
