# Handoff: Memokit

## Where the work stands (2026-12-31)

- Branch `usecase/memokit`, worktree `../websiap-starterkit-memokit`. Released up to `memokit/v0.1.8` (`8494b4d`). **v0.1.9 is ready to release: committed locally, not pushed, not tagged, no package kept.** Notes are in `src/project/release-notes.md`; this branch keeps no version number elsewhere.
- v0.1.9 changes (no new migrations; starter sync up to `main` `6b4ecd1ac9` plus wording/test fixes inside `src/features/memokit/`):
  - Fixed MCP `consent` texts in `src/features/memokit/tools.ts`: `read` now uses `graf & relasi` and includes `jumlah Daftar Tolak` (from `memokit.stats`); `write` now reflects permanent memory deletion, adding/removing `Daftar Tolak`, `membuat ruang` (no edit/delete), `membuat atau mengganti seluruh isi dokumen` (no delete), and `supersedes` links replacing older memories. Added `CONSENT_WRITE_TOOLS` and a test in `src/features/memokit/semantic-mcp.test.ts` that fails when a write tool changes without updating the reviewed list and verifies the rendered `/oauth/authorize` consent page.
  - Aligned `src/features/memokit/app/McpOnboarding.tsx` with `src/features/mcp/app/InstallGuide.tsx` (`Connectors` → `+ Add` → `Add custom connector` → `Continue`; `Plugins` → `+` → `Add custom MCP server` → `Server URL` / `OAuth`; `claudeCodeCommand` with `--scope user`; pointer to `Koneksi MCP` and `Buat token`; Cursor / Grok Build label; permission-neutral intro/linked copy).
  - Starter sync (`6b4ecd1ac9`): `McpGuide` no longer mentions disabled `notes` in `Pengaturan` → `Akses MCP`; `SidebarInset` gained `min-w-0` to prevent sideways page overflow; starter strings respect `roleLabels` and `nav.rename`.
  - Noted for future review (unchanged in 0.1.9): `memokit.get` is a `read` tool whose RPC (`memokitGetMemory`) writes `access_count`/`last_accessed_at` at most once per 24h; `memokit.tombstone_remove` accepts any owned integer ID (not only IDs returned by `memokit.forget`); `memokit.remember` accepts `author_kind: 'human'` overriding the default `'agent'`; starter's Google login (`src/features/auth/routes/api/auth/google/[action].ts`) still calls legacy `oauth2/v3/userinfo`.
- **Emptying a real index is still untried** (from 0.1.7). If Vectorize refuses, the app retries every hour (sooner after a save) and goes on where it stopped; notes and documents are not touched, and Perawatan keeps saying that the index is being emptied. Nothing has been tried against a real Vectorize index or Workers AI yet (tests use `setVectorStoreDouble`). In the browser, "emptying" and "empty" on `/app/maintenance` were only seen with a mocked status answer.

## Next

- Release v0.1.9 (`websiap-release`) when the user asks: push, wait for checks, build the package, tag.
- After the release, on a test install with real bindings: turn semantic search off and see `/app/maintenance` say the index is empty, then on, and see it fill.
- Calibrate `memokit.semanticMinScore` (default `0.5`, unmeasured) on `test2-memokit` (which still ran v0.1.2 on 2026-12-19): set it to `0`, run unrelated queries and paraphrases, read the similarity badges, and put the floor between them. Baseline of 36 queries on v0.1.2: rank 1 for 58%, top 5 for 92%, MRR 0.72. Test data there: 72 memories (tag `eval-vektor`), document `eval-panduan-onboarding`, space `eval-sandbox`.
- Still open: paraphrases over documents are weak (1 of 3 at rank 1).
- Consider tightening `memokit.tombstone_remove`, `memokit.remember` (`author_kind`), and verifying whether `memokit.get` access tracking fits read-only MCP semantics.

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts` (memories), `knowledge.ts` (spaces, documents, graph), `semantic.ts` (ranking, sync, emptying, alarm), `ops.ts` (JSONL, keys), `privacy.ts` with `spoken-secrets.ts`, `tools.ts` (MCP tools, `consent`, `CONSENT_WRITE_TOOLS`), `upgrade.test.ts` (0.1.7 → 0.1.8 upgrade verification).
- `src/project/`: combined navigation, settings overrides, binding types, installer metadata, release notes. `home`, `notes`, and `mail` are disabled; `/` and `/admin` lead to `/app`.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys, maintenance runs, and vector state are left out of backups.

## Good to know

- Unclear sentences that stay as typed, on purpose: a plain word after "adalah" ("kata sandi wifi adalah melati"), several words, no link word ("password wifi melati123"), "kata sandi wifi - melati123". Known limit, kept on purpose (decided 2026-12-27): the older rule for `password:`, `token:`, and `secret:` hides the rest of the line, also ordinary text ("password: diganti tiap bulan").
- Filling the index reads all notes of an account per batch of 32, so refilling thousands of notes costs many rows read on the Free Plan (about 1.5 million for 5,000 notes). Emptying does not.
- Real bindings in dev need `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and consume quota. Local search is FTS5 only.
- Do not run `dev` and `preview` together or reset local state. `.mcp.json` and `.omp/` in the worktree are the user's: leave them untracked.
- JSONL imports: 512 KiB for the whole request; a tombstone conflict aborts the batch.
- Embedding model: `@cf/google/embeddinggemma-2` (256 dimensions, active; replaced deprecated `@cf/google/embeddinggemma-300m`).
