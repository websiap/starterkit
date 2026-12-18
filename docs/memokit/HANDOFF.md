# Handoff: Memokit

## Where the work stands (2026-12-19)

- `usecase/memokit` is on `origin`. Phases 0–5 and the release step in [PLAN.md](PLAN.md) are complete. The remote tag `memokit/v0.1.0` points to `752414d58d8caf8e147fe932adc752e7c8fd9504`. The release notes in PLAN and this handoff follow the tag in a documentation-only commit.
- [Release workflow](https://github.com/websiap/starterkit/actions/runs/50403661142) passed `bun run check`, `bun run test`, and the installer build. The workflow uploaded `memokit-0.1.0` as an artifact and uploaded the package to the installer's R2 bucket. No Worker deployment or GitHub Release was requested or performed.
- [SPEC.md](SPEC.md) is approved. Local checks passed: project guard, typecheck, build, tests (653 passed, 23 skipped), installer smoke test, ZIP checksum and metadata. TC-01–15 use local workerd. TC-16 passed in Chromium at 1366 and 360 px, not on a physical phone. No unfinished implementation steps.

## Next

- No open MVP or release steps. The ideas in **Later** are not part of v0.1.0.
- For a deployment, provision the Vectorize index and metadata indexes described in `src/project/installer.json` and bind `AI` and `VECTORS` as in `wrangler.jsonc`. Verify live indexing, semantic recall, and scheduled maintenance on that installation. Set the public base URL and allowed clients before enabling MCP in Pengaturan.

## What exists

- `src/features/memokit/`: `plugin.ts` wires four migrations and the RPCs. `server.ts`, `knowledge.ts`, `semantic.ts`, and `ops.ts` implement personal memory, documents and graph, ranking and maintenance, and JSONL and key handling. `tools.ts` exposes OAuth MCP tools. Six test files cover the plugin.
- `src/project/`: combined navigation, settings overrides, binding types, and installer metadata. Memokit replaces the starter `home` plugin; `/` and `/admin` lead to `/app`. `notes` and `mail` are disabled.
- Browser requests use `/api/memokit`. Bearer clients use `/api/v1/memokit`. API keys and maintenance runs are excluded from SQL backup data, as are vector state and deletion queues.

## Good to know

- Local development uses `bun run dev` (verified on port 5187). Do not run preview concurrently or reset local state. Local setup and sample records were created for browser checks.
- Local search defaults to FTS5. Tests exercise hybrid search through `setVectorStoreDouble`. Opting into real bindings in dev requires both `CLOUDFLARE_REMOTE_BINDINGS=1` and `VITE_MEMOKIT_REMOTE=1` and may consume quota.
- Privacy defaults to `mask` with optional `strict`. JSONL uploads include the JSON envelope in the 512 KiB request limit. A tombstone conflict aborts the batch rather than restoring a rejected value.
