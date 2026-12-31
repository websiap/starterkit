# Handoff: Pantaw

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Branch `usecase/pantaw`, not pushed.
- Phase 0 (disable `notes`), Phase 1 (`AgentHub` and agent connection), and Phase 2 (admin APIs, verified Beszel install instructions, `/admin/servers` UI, 3-minute down/up status detection, orphan reconciliation on wake-up, and `last_seen_at` from last report when marking down) are implemented and committed on `usecase/pantaw`.
- Checks: `bun run check`, `bun run init-project --check`, `bun run build`, and `bun run test` pass (see `PLAN.md` progress log; re-run when picking up).
- Smoke check: `/admin/servers` returns 302 for anonymous and 200 for signed-in admin; `/api/admin/servers` full CRUD (list/add/rename/rotate/reset-fingerprint/delete) verified on port `5190` without exposing `token_hash` or private keys; dev server stopped cleanly.
- UI check was performed by orchestrator `t11r` at 1280 and 360 px with the real agent (no overflow, no console errors).

## Next

Phase 3, step 1 in `docs/pantaw/PLAN.md`:
1. Add migration for `agents_history` (`WITHOUT ROWID`, primary key `(system_id, bucket)`, listed in `rowlessTables`).
2. Send finished 10-minute buckets from `AgentHub` in one batched RPC call at each bucket boundary, and purge rows older than 30 days once daily in that call.
3. Build `/admin/servers/:id` with system facts, current values, and SVG line charts (ranges **24 jam**, **7 hari**, **30 hari**). Link server cards on `/admin/servers` to `/admin/servers/:id` (`TC-07`, `TC-13`).

## What exists

- `src/project/config.ts`: `appName: 'Pantaw'`, `disabled: ['notes']`.
- `src/durable-objects.ts`, `wrangler.jsonc`, `src/project/env.d.ts`: `AgentHub` Durable Object class, `AGENT_HUB` binding, and `v2` migration (edited in place; never deployed).
- `src/features/agents/`:
  - `plugin.ts`: `agents_0001_spike` + `agents_0002_systems`, `serverApi` `/api/beszel`, and `Db` RPCs (`agentsPublicKey`, `agentsEnsureHubKey`, `agentsSignToken`, `agentsCreateSystem`, `agentsRenameSystem`, `agentsRotateToken`, `agentsFindSystemByTokenHash`, `agentsFindSystemById`, `agentsListSystems`, `agentsListUpSystems`, `agentsRecordHandshake`, `agentsUpdateSystemFacts`, `agentsMarkSystemsDown`, `agentsMarkSystemUp`, `agentsResetFingerprint`, `agentsDeleteSystem`).
  - `server.ts`: encrypted hub Ed25519 key (`SETTINGS_KEY`, `encryptSecret`/`decryptSecret`), `WeakMap` signing key cache, server name/limit rules, token rotation, fingerprint reset, and down/up transitions (`agentsMarkSystemsDown` updates `last_seen_at` from last report without moving it backward).
  - `hub.ts`: single `AgentHub` DO (`getByName('main')`), Hibernation API tags (`beszel-agent`, `sys:<id>`), compact attachment (`< 1800` B) with `HubSummary` and `BucketSums`, `pendingDown` (`{ ls, due }`) in DO storage, cold-start `reconcileUpSystems` (`agentsListUpSystems` once per wake-up) to catch sockets vanished without close/error (with 3-min grace window against false downs after deploys), and one 60 s aligned alarm.
  - `contract.ts`, `cbor.ts`, `crypto.ts`: protocol codec/constants, `toServerView`, `parseSystemName`, `parseServerId`, `generateAgentToken`, `installScriptCommand`, `dockerComposeYaml`, `DOWN_AFTER_MS`.
  - `routes/api/beszel/agent-connect.ts`: agent WebSocket endpoint (signs token inside `Db`).
  - `routes/api/admin/servers/`: `index.ts` (`GET`, `POST`), `[id]/index.ts` (`PATCH`, `DELETE`), `[id]/token.ts` (`POST`), `[id]/reset-fingerprint.ts` (`POST`). All admin-only via `/api/admin/**`; never return `token_hash` or private key.
  - `client.ts`, `routes/admin/servers.tsx`, `admin/ServersPage.tsx`, `admin/ServerDialogs.tsx`, `admin/format.ts`: sidebar entry (**Server**), responsive server cards with usage bars, 30 s visible refresh, one-time instructions dialog (Skrip instalasi + Docker Compose), and rename/rotate/reset/delete dialogs.
  - `agents.test.ts`: 18 tests covering CBOR, Ed25519, TC-01, TC-02, TC-03, TC-04, TC-05, TC-06, TC-08, and 3-minute down/up detection (clean disconnect, socket vanished without close handshake, connected-but-silent agent, and `last_seen_at` accuracy).
- `.spike/` (gitignored): official `beszel-agent` v0.22.0 binary and local test artifacts.

## Good to know

- Dev: `bunx vite --host 127.0.0.1 --port 5190 --strictPort` (local account `admin` / `Password123!@#`). Do not reset `.wrangler/state`.
- Install script and compose flags were verified against `henrygd/beszel` `main` (`supplemental/scripts/install-agent.sh` and `internal/site/src/components/install-dropdowns.tsx`).
- Starter CSRF middleware requires `Content-Type: application/json` on `POST`/`PATCH` API requests; `request()` in `src/ui/shared.ts` sends it automatically.
- `agentsDeleteSystem` removes the server row; Phase 3 and Phase 5 should also remove `agents_history` and `agents_alert_state` rows when deleting a server (`TC-09`).
- Never print or commit `.dev.vars`, `.spike/token`, or cookies.
