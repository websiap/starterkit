# Handoff: Pantaw

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-02)

- Branch `usecase/pantaw`, pushed. Phases 0-5 done; Phase 6 partly (README, deploy with a connected agent, 5-hour cost sample).
- Released `0.1.0` (`pantaw/v0.1.0`) and `0.1.1` (`pantaw/v0.1.1` at `cc04659cb`: grouped sidebar, uninstall dialog); the installer holds both packages.
- The uninstall commands in that dialog have not been run on a real server.
- Deployed (`0.1.1`) at `https://pantaw.websiap-dev.workers.dev`, visible in the installer catalog. Not proven: real Telegram delivery, cost over a full day and with many servers.

## Next

Phase 6 in `docs/pantaw/PLAN.md`:
1. Measure a full day (both Durable Objects) from Cloudflare dashboard screenshots the user sends; update SPEC section 8.
2. Real Telegram test: the user enters the bot token in Pengaturan (never in chat), sends a test from Peringatan, and stops the agent for ~5 minutes.

## What exists

- `src/project/config.ts`: `appName: 'Pantaw'`, `disabled: ['notes']`, sidebar groups through `nav.group` and `nav.order`.
- `src/durable-objects.ts`, `wrangler.jsonc`, `src/project/env.d.ts`: `AgentHub` Durable Object class, `AGENT_HUB` binding, and `v2` migration.
- `src/features/agents/`:
  - `plugin.ts`: `agents_0001_spike`, `agents_0002_systems`, `agents_0003_history` (`WITHOUT ROWID`, in `rowlessTables`), `agents_0004_alert_state` (`WITHOUT ROWID`), `serverApi` `/api/beszel`, and `Db` RPCs.
  - `server.ts`: encrypted hub Ed25519 key, server CRUD, token rotation (clears `agents_alert_state`), fingerprint reset, down/up transitions with once-only alert events, `flushHistory` (atomic threshold evaluation with 5-point hysteresis on 10-min averages, `last_seen_at` refresh, daily purge), `getHistory`, `deleteSystem` (removes history & alert state, keeps `alerts_log`).
  - `hub.ts`: single `AgentHub` DO, Hibernation API, `pendingDown`, durable `pendingBuckets`, cold-start `reconcileUpSystems`, 60 s aligned alarm, `fetchContainers` (10 s timeout), and non-blocking `ctx.waitUntil(notifyEvents(...))` dispatch outside `Db`'s write lock.
  - `routes/api/admin/servers/`: `index.ts`, `[id]/index.ts` (`GET`, `PATCH`, `DELETE`), `[id]/token.ts`, `[id]/reset-fingerprint.ts`, `[id]/containers.ts` (`GET`).
  - `admin/`: `ServersPage.tsx`, `ServerDialogs.tsx`, `ServerDetailPage.tsx`, `LineChart.tsx` (HTML labels at 11 px, full `[now - range, now]` domain), `ContainersSection.tsx`, `format.ts`.
  - `agents.test.ts`: 25 tests covering CBOR, Ed25519, TC-01..TC-13, orphan socket recovery, `last_seen_at`, bucket staging/retry, daily purge, and alert transitions/hysteresis.
- `src/features/alerts/`:
  - Adapted from `origin/usecase/server-manager` (`alerts_log`, max 200 entries, no FK so entries survive server deletion).
  - `settings.ts`: section **Peringatan Telegram** (`alerts.enabled`, encrypted `alerts.botToken`, `alerts.chatId`, `alerts.cpuThreshold`, `alerts.memThreshold`, `alerts.diskThreshold` 0–100 default 0 with exact error `'Isi angka 0 sampai 100.'`).
  - `telegram.ts`: Bot API sender with 10 s timeout, token redaction on network/API errors, never throws, never retries failed sends.
  - `routes/api/admin/alerts/`: `index.ts` (`GET`), `test.ts` (`POST`).
  - `client.ts`, `routes/admin/alerts.tsx`, `admin/AlertsPage.tsx`: **Peringatan** sidebar entry, status notices, test button, alert log table.
  - `alerts.test.ts`: 5 tests covering test send, failure/network redaction, threshold validation, 200-row cap, access control, and durations.
- `.spike/` (gitignored): official `beszel-agent` v0.22.0 binary and local test artifacts.

## Good to know

- Dev: `bunx vite --host 127.0.0.1 --port 5190 --strictPort` (local account `admin` / `Password123!@#`). Do not reset `.wrangler/state`.
- `agents_history` is in `rowlessTables`; `agents_hub_keys`, `agents_systems`, `agents_alert_state`, and `alerts_log` are included in backups.
- Threshold alerts evaluate strictly on 10-minute averages inside `flushHistory`'s SQLite transaction, so failed/retried flushes never announce twice.
- Never print or commit `.dev.vars`, `.spike/token`, bot tokens, or cookies.
