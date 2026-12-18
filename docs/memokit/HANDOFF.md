# Handoff: Memokit

## Where the work stands (2026-12-19)

- `usecase/memokit`: phases 0–5 of [PLAN.md](PLAN.md) complete in the local feature commit, not pushed. No release tag or deployment. No unfinished implementation steps.
- The user approved [SPEC.md](SPEC.md): combined areas, `notes` and `mail` disabled, default `mask` with optional `strict`, Workers AI + Vectorize with FTS5 fallback, scoped personal API keys in the MVP.
- `bun run init-project --check`, `bun run check`, `bun run build`, and `bun run test` passed (653 passed, 23 skipped). TC-01–15 use local workerd. TC-16: Chromium at 1366 and 360 px, including memory detail, spaces, document editing, graph, tombstones, maintenance, and API keys. Not tested on a physical phone or a deployed Cloudflare account.

## Next

- No remaining MVP steps. Release only on an explicit request; follow the release gate in PLAN and `websiap-release`. The ideas in **Later** are not in this release.
- For a deployment, provision the Vectorize index and metadata indexes described in `src/project/installer.json` and bind `AI` and `VECTORS` as in `wrangler.jsonc`. Verify live indexing, semantic recall, and scheduled maintenance on that installation. Set the public base URL and allowed clients before enabling MCP in Pengaturan.

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts`, `knowledge.ts`, `semantic.ts`, and `ops.ts` implement personal memory, documents and graph, ranking and maintenance, and JSONL and key handling. `tools.ts` exposes OAuth MCP tools. Six test files cover the plugin.
- `src/project/`: combined navigation and settings overrides, binding types and installer metadata. Memokit replaces the starter `home` plugin; `/` and `/admin` lead to `/app`.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys and maintenance runs are excluded from SQL backup data, as are vector state and deletion queues.

## Good to know

- Local development uses `bun run dev` (verified on port 5187). Do not run preview concurrently or reset local state. Local setup and sample records were created for browser checks.
- Local search defaults to FTS5. Tests exercise hybrid search through `setVectorStoreDouble`. Opting into real bindings in dev requires both `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and may consume quota.
- JSONL uploads include the JSON envelope in the 512 KiB request limit. A tombstone conflict aborts the batch rather than restoring a rejected value.
