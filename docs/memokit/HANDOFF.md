# Handoff: Memokit

## Where the work stands (2026-12-19)

- `usecase/memokit` is on `origin` and includes starter `1f22652` (coding-agent OAuth, manual MCP access tokens). Phases 0–5 and both release steps in [PLAN.md](PLAN.md) are complete.
- Remote tags: `memokit/v0.1.1` at `c34ee670527ff2de4567471ba98d5cd03a1eb53c` (current), `memokit/v0.1.0` at `752414d`. Release run [50426509232](https://github.com/websiap/starterkit/actions/runs/50426509232) passed and uploaded the installer to R2.
- The Websiap catalog shows Memokit (`notebook-pen`) with `offered_version` `0.1.1` and tags `pribadi`, `developer`, `ai`, `api-otomasi`. `follow_latest` is the owner's choice (currently false, set by the user); nothing resets it automatically.
- The installed instance (`https://test-memokit.websiap-dev.workers.dev`) was checked through MCP. Embeddings and Vectorize work: a memory about a Cloudflare deploy was found by the paraphrase `bagaimana proses rilis ke server?`, ranked first, with no shared keywords. Two limits were observed and are not yet fixed: (1) `vectorStore.query` keeps every Vectorize match regardless of score, so an unrelated query (`resep rendang padang`) returned all memories; (2) a new memory needs roughly a minute before the vector index has it, while FTS finds it immediately. Probe data was deleted; the instance is empty again.
- Local checks on the released commit: `init-project --check`, `tsc`, 670 tests (24 skipped), installer smoke test, ZIP checksum and metadata. No uncommitted work. No Worker deployment.

## Next

- No open MVP or release steps. The **Later** ideas are not in v0.1.1.
- Open quality issue before the next release, if the owner wants it: drop Vectorize matches below a similarity floor in `vectorStore.query` (currently every match is a candidate, so unrelated memories surface), and cover it with a test using `setVectorStoreDouble`. Pick the floor from a few real queries on the installed instance.
- Raising semver: sync, verify, tag `<project>/v<version>`, wait for the release workflow, then set the catalog pin (see above).

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts`, `knowledge.ts`, `semantic.ts`, and `ops.ts` implement personal memory, documents and graph, ranking and maintenance, and JSONL and key handling. `tools.ts` exposes 15 MCP tools. Six test files cover the plugin.
- `src/project/`: combined navigation, settings overrides, binding types, installer metadata. Memokit replaces the starter `home` plugin; `/` and `/admin` lead to `/app`. `notes` and `mail` are disabled.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys and maintenance runs are excluded from SQL backup data, as are vector state and deletion queues.

## Good to know

- Local development: `bun run dev` (verified on port 5187). Do not run preview concurrently or reset local state.
- Local search defaults to FTS5. Tests exercise hybrid search through `setVectorStoreDouble`. Real bindings in dev need `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and consume quota.
- Privacy defaults to `mask` with optional `strict`. JSONL uploads include the JSON envelope in the 512 KiB request limit. A tombstone conflict aborts the batch rather than restoring a rejected value.
