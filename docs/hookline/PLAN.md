# Hookline plan

[SPEC.md](SPEC.md) is the contract. Each step ends with its tests passing (`bun run check`, `bun run test`). Tests mock `fetch` for targets and never call the network (follow qris-bridge's `src/features/gb/callbacks.test.ts` and `testing.ts`).

Reuse map (copy the approach and its tests, never import across branches):

| Piece | Source |
|---|---|
| Signed delivery, no redirects, timeout, status recording | `usecase/qris-bridge`: `src/features/gb/callbacks/{deliver,server,contract}.ts`, `crypto.ts` (`hmacSha256Hex`) |
| Alarm loop, batches per step, retry after failure | `usecase/ruangtim`: `src/features/ruangtim/{scheduler,jobs}.ts` |
| Local time in a time zone | `usecase/ruangtim`: `src/features/ruangtim/recurrence.ts` |
| API keys (`prefix_` + 32 bytes, SHA-256 hash, shown once, rotate) and `serverApi` routes with English errors | `usecase/sheetapi`: `src/features/sheetapi/server.ts`, `routes/api/v1/`; `sha256Hex` from `main`'s `src/features/mcp/tokens` |
| Sealing secrets | `main`: `encryptSecret`/`decryptSecret` in `src/features/settings/crypto.ts` |
| Mail outbox driven by a project alarm | `main`: `deliverDue`, `nextMailDue`, `enqueueMail` in `src/features/mail/server.ts` |
| WebSocket updates (Phase 2) | `usecase/qris-bridge` plugin `fetch` + `afterWrite` |
| MCP tools (Phase 2, last) | `main`: README "MCP (AI apps)", "Tools for a feature" |

## Phase 0: project setup

- [ ] 0.1 `bun run init-project hookline` on `usecase/hookline` (worker `hookline`, class alias `HooklineDb`); `bun run init-project --check`.
- [ ] 0.2 `src/project/config.ts`: app name "Hookline", `areas: 'combined'`, disable `notes`, `home`, `mcp`. `src/project/settings.overrides.ts`: public sign-up off.
- [ ] 0.3 `AGENTS.project.md` (reading order: HANDOFF, SPEC, PLAN; plugin name, prefixes, security rules) and `docs/hookline/HANDOFF.md`.
- [ ] 0.4 Empty `hookline` plugin with `hookline_0001_init` (SPEC §13), serving `/` → `/app`. Check and tests green; first commit.

## Phase 1: core delivery

- [ ] 1.1 **Target validation** (pure module): SPEC §5.1 with table tests (IPv4, IPv6, mapped IPv6, hostnames, own host, settings).
- [ ] 1.2 **Settings** `settings.ts` (SPEC §10) and lazy signing secret.
- [ ] 1.3 **API keys**: create/list/revoke/rotate RPCs, admin Console API, bearer auth helper for `/api/v1` with `read`/`write` scope, `last_used_at` updated best-effort (separate `write` via `waitUntil`, as sheetapi counts usage).
- [ ] 1.4 **Jobs API**: contract parsing (§3.2 limits), `POST /jobs`, `/jobs/batch`, idempotency (§3.4, check and insert in one `write`), queues auto-created, alarm moved earlier on create.
- [ ] 1.5 **Delivery engine** (§7): claim with leases, parallel send, Standard Webhooks signing, attempt recording, retry classification and backoff with `Retry-After`, lease recovery, queue concurrency and pause, `maxInFlight`, round time budget, next-alarm calculation, starter mail `deliverDue` in the round. Tests with a fake clock and mocked fetch: success, each retryable class, non-retryable, redirect, timeout, `Retry-After`, lost lease, concurrency limits, blocked target at send time.
- [ ] 1.6 **Job management**: list/get/attempts, cancel, retry, bulk retry/cancel, queues API.
- [ ] 1.7 **Cron parser and next-run** (pure module): fields, names, OR rule, DST gaps and repeats, interval anchoring. Table tests across `Asia/Jakarta`, `Europe/Berlin`, `America/New_York`.
- [ ] 1.8 **Schedules**: CRUD, pause/resume, run now, runs history, materialization in the alarm with the missed-run rule (§6).
- [ ] 1.9 **Webhooks**: endpoints CRUD with sealed secrets, filter matching, publish with fan-out in one `write`, event dedup, test, replay, secret rotation with 24 h overlap (two signatures).
- [ ] 1.10 **Retention purge** (§8) and `rowlessTables`; backup tests still pass (`tests/backup-lock.test.ts` classifies every method).
- [ ] 1.11 **Audit log** (§9) written in the same `write` as each recorded change.
- [ ] 1.12 **Console** (§12, without Insiden): Ringkasan, Jobs + detail, Webhooks + event timeline, Jadwal with cron preview, Antrian, API Key, Log Audit, Pengaturan with "Cara pakai". Browser check on desktop and mobile with the local dev account.
- [ ] 1.13 **Release gate**: `bun run check`, `bun run test`, `init-project --check`, production build; end-to-end on `bun run dev` against a local echo target (a job, a failing-then-succeeding job, a webhook to two endpoints, a cron every minute); README section for the project; HANDOFF updated.

## Phase 2: operations

- [ ] 2.1 **Alerts by email** (`hookline.alertEmail`): message failed permanently, endpoint became failing, schedule run missed; at most one digest per 15 minutes, through `enqueueMail`.
- [ ] 2.2 **Insiden** page and API: failing endpoints, repeated failures by target host, missed runs.
- [ ] 2.3 **Webhook recovery**: preview and replay failed deliveries of an endpoint in a time window; optional auto-disable after 5 days failing.
- [ ] 2.4 **Schedule backfill**: run a missed occurrence; schedule health (next run, last result, missed count).
- [ ] 2.5 **Request secrets** `{{secret:NAME}}` (§5.2): sealed store, admin UI, substitution at send time, never echoed.
- [ ] 2.6 **Realtime Console** over WebSocket.
- [ ] 2.7 **API rate limit per key** (`RATE_LIMITED`, `X-RateLimit-*`, `Retry-After`).
- [ ] 2.8 **OpenAPI document** served at `/api/v1/openapi.json`, kept in sync by a test that checks every `/api/v1` route is described.
- [ ] 2.9 **MCP (only if needed)**: enable the starter `mcp` plugin and add Hookline tools: `hookline.jobs.create/list/get/retry/cancel`, `hookline.events.publish`, `hookline.schedules.list/create/run/pause` (read and write scopes as the starter's grants). Last step; skip if no AI client needs it.

## Log

- 2026-12-12: spec and plan drafted. Branch `usecase/hookline` created from `main` at `195c1d196`; nothing implemented.
