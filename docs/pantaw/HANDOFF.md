# Handoff: Pantaw

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Branch `usecase/pantaw`, not pushed.
- Phase 0, Phase 1, Phase 2 (including down-detection bug fixes), and Phase 3 (history storage, boundary flush with durable staging & retry, daily 30-day purge, `/admin/servers/:id` page, SVG line charts) are implemented and committed on `usecase/pantaw`.
- Checks: `bun run check`, `bun run init-project --check`, and `bun run test` pass (re-run when picking up).

## Next

Phase 4, step 1 in `docs/pantaw/PLAN.md`:
1. Add on-demand container fetch through `AgentHub` with a 10 s timeout and exact SPEC messages (`Server sedang tidak tersambung.`, `Agent tidak menjawab. Coba lagi.`).
2. Add `GET /api/admin/servers/:id/containers` (admin-only, not stored).
3. Add the **Container** section with **Muat ulang** to `/admin/servers/:id` (`TC-12`).

## What exists

- `src/project/config.ts`: `appName: 'Pantaw'`, `disabled: ['notes']`.
- `src/durable-objects.ts`, `wrangler.jsonc`, `src/project/env.d.ts`: `AgentHub` Durable Object class, `AGENT_HUB` binding, and `v2` migration.
- `src/features/agents/`:
  - `plugin.ts`: `agents_0001_spike`, `agents_0002_systems`, `agents_0003_history` (`WITHOUT ROWID`, in `rowlessTables`), `serverApi` `/api/beszel`, and `Db` RPCs including `agentsFlushHistory` and `agentsGetHistory`.
  - `server.ts`: encrypted hub Ed25519 key, server management, down/up transitions, `flushHistory` (upsert weighted average, refresh `last_seen_at`, optional daily purge), `getHistory` (`24h`/`7d`/`30d` aggregation keeping gaps), `deleteSystem` (removes history too).
  - `hub.ts`: single `AgentHub` DO, Hibernation API, `pendingDown`, durable `pendingBuckets` staging on close/replace/rollover, single `agentsFlushHistory` RPC at bucket boundary (retried on failure), daily purge (`lastPurgeAt`), cold-start `reconcileUpSystems`, and 60 s aligned alarm.
  - `routes/api/admin/servers/`: `index.ts`, `[id]/index.ts` (`GET`, `PATCH`, `DELETE`), `[id]/token.ts`, `[id]/reset-fingerprint.ts`.
  - `admin/`: `ServersPage.tsx` (links cards to `/admin/servers/:id`), `ServerDialogs.tsx`, `ServerDetailPage.tsx`, `LineChart.tsx` (dependency-free SVG, breaks line on missing buckets), `format.ts`.
  - `agents.test.ts`: 21 tests covering CBOR, Ed25519, TC-01..TC-08, TC-13, orphan socket recovery, `last_seen_at`, bucket staging/retry, and daily purge.
- `.spike/` (gitignored): official `beszel-agent` v0.22.0 binary and local test artifacts.

## Good to know

- Dev: `bunx vite --host 127.0.0.1 --port 5190 --strictPort` (local account `admin` / `Password123!@#`). Do not reset `.wrangler/state`.
- `agents_history` is in `rowlessTables`: backups keep its schema (`WITHOUT ROWID`) and omit its rows, while keeping `agents_hub_keys` and `agents_systems`.
- Never print or commit `.dev.vars`, `.spike/token`, or cookies.
