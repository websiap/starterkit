# Handoff: Pantaw

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Branch `usecase/pantaw`, not pushed.
- Phase 0, Phase 1, Phase 2 (including down-detection fixes), Phase 3 (history storage, durable boundary flush, daily purge, `/admin/servers/:id`, SVG line charts), and Phase 4 (on-demand containers with 10 s timeout and **Container** section) are implemented and committed on `usecase/pantaw`.
- Checks: `bun run check`, `bun run init-project --check`, `bun run build`, and `bun run test` pass (re-run when picking up).

## Next

Phase 5, step 1 in `docs/pantaw/PLAN.md`:
1. Copy the `alerts` plugin from `origin/usecase/server-manager` (settings, `telegram.ts`, log, test page, tests) and add global CPU, memory, and disk threshold settings (0–100, default 0).
2. Add `agents_alert_state`, wire Telegram down/recovery alerts to Phase 2 status transitions in `AgentHub`, and evaluate thresholds at each 10-minute bucket flush (sending never blocks collection).
3. Ensure deleting a server removes `agents_alert_state` while keeping `alerts_log` entries (`TC-09`, `TC-10`, `TC-11`).

## What exists

- `src/project/config.ts`: `appName: 'Pantaw'`, `disabled: ['notes']`.
- `src/durable-objects.ts`, `wrangler.jsonc`, `src/project/env.d.ts`: `AgentHub` Durable Object class, `AGENT_HUB` binding, and `v2` migration.
- `src/features/agents/`:
  - `plugin.ts`: `agents_0001_spike`, `agents_0002_systems`, `agents_0003_history` (`WITHOUT ROWID`, in `rowlessTables`), `serverApi` `/api/beszel`, and `Db` RPCs.
  - `server.ts`: encrypted hub Ed25519 key, server CRUD, token rotation, fingerprint reset, down/up transitions, `flushHistory`, `getHistory`.
  - `hub.ts`: single `AgentHub` DO, Hibernation API, `pendingDown`, durable `pendingBuckets`, single boundary flush with retry and daily 30-day purge, cold-start `reconcileUpSystems`, 60 s aligned alarm, and `fetchContainers` (10 s timeout, transient waiters, never stored).
  - `routes/api/admin/servers/`: `index.ts`, `[id]/index.ts` (`GET`, `PATCH`, `DELETE`), `[id]/token.ts`, `[id]/reset-fingerprint.ts`, `[id]/containers.ts` (`GET`).
  - `admin/`: `ServersPage.tsx`, `ServerDialogs.tsx`, `ServerDetailPage.tsx`, `LineChart.tsx`, `ContainersSection.tsx`, `format.ts`.
  - `agents.test.ts`: 22 tests covering CBOR, Ed25519, TC-01..TC-08, TC-12, TC-13, orphan socket recovery, `last_seen_at`, bucket staging/retry, and daily purge.
- `.spike/` (gitignored): official `beszel-agent` v0.22.0 binary and local test artifacts.

## Good to know

- Dev: `bunx vite --host 127.0.0.1 --port 5190 --strictPort` (local account `admin` / `Password123!@#`). Do not reset `.wrangler/state`.
- `agents_history` is in `rowlessTables`: backups keep its schema (`WITHOUT ROWID`) and omit its rows, while keeping `agents_hub_keys` and `agents_systems`.
- Containers are fetched on demand from the agent (not stored in `Db` or socket attachments), and ad-hoc container refreshes do not add samples to `BucketSums`.
- Never print or commit `.dev.vars`, `.spike/token`, or cookies.
