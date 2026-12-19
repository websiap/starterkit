# Handoff: Memokit

## Where the work stands (2026-12-19)

- `usecase/memokit` is on `origin` and includes starter `1f22652` (coding-agent OAuth, manual MCP access tokens). Phases 0–5 and both release steps in [PLAN.md](PLAN.md) are complete.
- Remote tags: `memokit/v0.1.1` at `c34ee670527ff2de4567471ba98d5cd03a1eb53c` (current), `memokit/v0.1.0` at `752414d`. Release run [50426509232](https://github.com/websiap/starterkit/actions/runs/50426509232) passed and uploaded the installer to R2.
- The Websiap catalog shows Memokit (`notebook-pen`) with `offered_version` `0.1.1`, `follow_latest` false, tags `pribadi`, `developer`, `ai`, `api-otomasi`. A release resets `follow_latest` to true, so re-pin after each upload.
- The installed instance is reachable through the `/mcp` connection of `fadlee` (admin). An MCP round trip passed: remember, list, search (keyword, `mode: fts`), recall (`mode: hybrid`), privacy masking (`DB_PASSWORD=[RAHASIA_DISEMBUNYIKAN]`, `redacted: true`), forget with a tombstone, tombstone removal. The probe data was deleted; the instance is empty again.
- Local checks on the released commit: `init-project --check`, `tsc`, 670 tests (24 skipped), installer smoke test, ZIP checksum and metadata. No uncommitted work. No Worker deployment.

## Next

- No open MVP or release steps. The **Later** ideas are not in v0.1.1.
- The installed instance returns `hybrid` from `recall`, which means the vector path is reachable; it has no data yet. First real checks after connecting an agent: write a memory from a client, confirm it appears in the dashboard, and confirm scheduled maintenance runs without errors.
- Raising semver later: sync, verify, tag `<project>/v<version>`, wait for the release workflow, then re-save the catalog pin (see above).

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts`, `knowledge.ts`, `semantic.ts`, and `ops.ts` implement personal memory, documents and graph, ranking and maintenance, and JSONL and key handling. `tools.ts` exposes 15 MCP tools. Six test files cover the plugin.
- `src/project/`: combined navigation, settings overrides, binding types, installer metadata. Memokit replaces the starter `home` plugin; `/` and `/admin` lead to `/app`. `notes` and `mail` are disabled.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys and maintenance runs are excluded from SQL backup data, as are vector state and deletion queues.

## Good to know

- Local development: `bun run dev` (verified on port 5187). Do not run preview concurrently or reset local state.
- Local search defaults to FTS5. Tests exercise hybrid search through `setVectorStoreDouble`. Real bindings in dev need `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and consume quota.
- Privacy defaults to `mask` with optional `strict`. JSONL uploads include the JSON envelope in the 512 KiB request limit. A tombstone conflict aborts the batch rather than restoring a rejected value.
