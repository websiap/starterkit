# Handoff: Memokit

## Where the work stands (2026-12-19)

- `usecase/memokit` is on `origin` and includes starter `1f22652` (coding-agent OAuth, manual MCP access tokens). Phases 0–5 and the release steps in [PLAN.md](PLAN.md) are complete.
- Remote tags: `memokit/v0.1.2` at `7374658` (current), `memokit/v0.1.1` at `c34ee67`, `memokit/v0.1.0` at `752414d`. Release run [50429246460](https://github.com/websiap/starterkit/actions/runs/50429246460) passed and uploaded the installer to R2.
- The Websiap catalog shows Memokit (`notebook-pen`) with `offered_version` `0.1.2` and tags `pribadi`, `developer`, `ai`, `api-otomasi`. `follow_latest` is true, the owner's own setting; saving a release writes it explicitly, so pass the owner's value when saving.
- v0.1.2 adds the similarity floor: `recall` drops Vectorize neighbours below cosine `0.35` (`SEMANTIC_MIN_SCORE`) before RRF, so an unrelated query returns no memories instead of every memory (TC-17). The full suite passed: 671 tests, 24 skipped.
- The installed instance (`https://test-memokit.websiap-dev.workers.dev`) still runs the build from before the floor, so it will keep padding results until it is reinstalled from the catalog. Its database was emptied of all probe data.
- Local checks on the released commit: `init-project --check`, `tsc`, full tests, installer smoke test, ZIP checksum, and `release.json` metadata. No Worker deployment.

## Next

- No open MVP or release steps. The **Later** ideas are not in v0.1.2.
- Expected next work, not requested yet: watch a fresh install of v0.1.2 for two things the live probe exposed — whether the `0.35` floor is too strict on real paraphrases (raise or lower `SEMANTIC_MIN_SCORE` in `vectors.ts`), and whether the roughly one-minute gap before a new memory is vector-searchable matters in practice.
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
