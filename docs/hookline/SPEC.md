# Hookline specification

Hookline is a self-hosted HTTP delivery service: background HTTP jobs, outbound signed webhooks, and HTTP schedules, with a delivery log and a Console to see and recover failures. One deployed Worker serves one workspace (one person or one team). It is not a multi-tenant SaaS: no tenants, plans, quotas, or billing.

Status: draft, not implemented. [PLAN.md](PLAN.md) orders the work.

## 1. Product model

- **One instance, one workspace.** Everything belongs to the instance. Accounts are the starter's (admin and members); public sign-up is off.
- **Callers** are the owner's other applications (any language, any host). They authenticate with an API key and call `/api/v1/*`.
- **Targets** are HTTP endpoints Hookline calls. They must be reachable from Cloudflare's network (see §5.1).
- **Delivery is at least once.** A target can receive the same request more than once and must use the delivery id to ignore duplicates.

Roles (starter roles, no new ones):

| Role | Can |
|---|---|
| admin | everything: API keys, settings, endpoints, schedules, queues, jobs |
| member | view everything except secrets; retry, cancel, and replay; pause and resume schedules |

Every Console action and API write is recorded in the audit log (§9) with the account or the API key that made it.

## 2. Concepts

| Concept | What it is |
|---|---|
| **API key** | `hk_…` secret a caller sends as `Authorization: Bearer`. Has a name and a scope (`read` or `write`). Stored as a SHA-256 hash, shown once. |
| **Message** | One HTTP request Hookline must deliver, with its state and attempts. A job is one message. A webhook event becomes one message per matching endpoint. A schedule run creates one message. |
| **Job** | A message a caller asked for directly: `POST /api/v1/jobs`. |
| **Queue** | A named label for jobs (`emails`, `exports`) with an optional concurrency limit. Jobs without a queue use `default`. |
| **Endpoint** | A webhook subscriber: URL, signing secret, event-type filter, enabled flag. |
| **Event** | A webhook payload of one type (`order.shipped`) published once; Hookline fans it out to each matching enabled endpoint. |
| **Delivery** | The message an event produced for one endpoint. |
| **Schedule** | A one-time, cron, or interval rule that creates a message from a request template at each occurrence. |
| **Run** | One occurrence of a schedule and the message it created (or why it did not create one). |
| **Attempt** | One HTTP call for a message: time, duration, status code or error, response headers and body preview. |

## 3. Messages

### 3.1 States

```
scheduled ──(due)──▶ pending ──(claimed)──▶ running ──▶ succeeded
                        ▲                      │
                        └──── retrying ◀───────┤ (retryable failure, attempts left)
                                               └──▶ failed (non-retryable, or no attempts left)
scheduled / pending / retrying ──(cancel)──▶ canceled
failed / canceled ──(manual retry)──▶ pending (attempt counter continues, max attempts renewed)
```

- `scheduled`: `run_at` is in the future. `pending`: due now. `retrying`: waiting for `next_attempt_at`.
- `running` holds a lease (`lease_until`). A message whose lease expired (the Durable Object was evicted mid-call) returns to `retrying` and its attempt is recorded as `lost`.

### 3.2 Request

A message stores the request it sends: `url`, `method` (`GET POST PUT PATCH DELETE`), `headers` (at most 50; names validated; `Host`, `Content-Length`, and the `Webhook-*`/`X-Hookline-*` headers are reserved), and `body` (string, at most 256 KiB; a JSON value is serialized and gets `Content-Type: application/json` unless set).

Hookline adds, on every attempt:

| Header | Value |
|---|---|
| `webhook-id` | the message id (stable across attempts and replays of the same message) |
| `webhook-timestamp` | Unix seconds of this attempt |
| `webhook-signature` | `v1,<base64 HMAC-SHA256>` of `id.timestamp.body` (Standard Webhooks); space-separated when two secrets are active |
| `X-Hookline-Attempt` | attempt number, from 1 |
| `X-Hookline-Kind` | `job`, `webhook`, or `schedule` |
| `User-Agent` | `hookline` |

Jobs and schedule runs are signed with the instance signing secret (Pengaturan); webhook deliveries with their endpoint's secret. A receiving app can verify any message with a Standard Webhooks library.

### 3.3 Attempts and retries

- Timeout per attempt: `timeout_ms`, default 30 s, range 1–60 s.
- Redirects are not followed (a signed body never goes to an address the owner did not configure). A 3xx is a non-retryable failure.
- **Success**: 2xx.
- **Retryable**: network error, timeout, 408, 429, 5xx. 429 and 503 honor `Retry-After` (seconds or HTTP date), capped at 24 h.
- **Non-retryable**: every other status. The message becomes `failed` at once.
- Backoff: `max_attempts` default 6 (range 1–20); delays 30 s, 2 min, 10 min, 1 h, 6 h, then 24 h for every later attempt, each ±10 % jitter.
- Attempt record: start time, duration, status code or error kind (`timeout`, `network`, `redirect`, `lost`, `blocked`), the response headers (allow-list: `content-type`, `retry-after`, `x-request-id`, `location`), and the first 4 KiB of the body. A setting can turn body previews off.

### 3.4 Idempotency

- Writes under `/api/v1` accept `Idempotency-Key` (1–255 printable ASCII). Hookline stores the key, a SHA-256 of the method, path, and body, and the created resource, for 24 h.
- Same key, same hash: answers `200` with the original resource (and `Idempotent-Replayed: true`).
- Same key, different hash: `409 IDEMPOTENCY_CONFLICT`.
- The check and the insert run in one `write(...)` call, so two concurrent requests cannot both create.

### 3.5 Queues and concurrency

- A queue has a name (`[a-z0-9_-]{1,64}`), an optional `concurrency` (1–50), and an optional `paused` flag. `default` always exists and cannot be deleted.
- Creating a job with an unknown queue name creates the queue.
- A paused queue keeps accepting jobs but delivers none.
- Instance limit: at most 20 messages running at once (`hookline.maxInFlight` setting, 1–50). A queue's limit applies within it.
- Order is by due time, not guaranteed FIFO across retries.

## 4. Webhooks

- **Endpoint**: `url`, `description`, `event_types` (a list of exact types or prefixes ending in `.*`; empty means all), `enabled`, `secret` (`whsec_` + 32 random bytes base64; sealed with `SETTINGS_KEY` through `encryptSecret` from `src/features/settings/crypto.ts`; shown once on creation and rotation; an admin can reveal it again).
- **Rotation**: a new secret becomes primary; the old one keeps signing for 24 h (both signatures sent), then is dropped.
- **Publish**: `POST /api/v1/events { type, payload, id? }` stores the event and creates one delivery per matching enabled endpoint, in the same `write(...)`. `type` matches `[a-z0-9_.-]{1,128}`. The optional `id` (or `Idempotency-Key`) deduplicates publishes. The response lists the deliveries.
- **Test**: send a `hookline.test` event to one endpoint, even a disabled one.
- **Replay**: create a new delivery for the same event and endpoint (a new message id; the payload and event id stay the same). Each delivery's body contains the event id, so a receiver can deduplicate on it.
- **Recovery**: for one endpoint, replay every failed delivery in a time window; preview the count first. Phase 2.
- **Failing endpoint**: an endpoint whose last 10 deliveries all failed, or whose last success is older than 24 h while deliveries failed since, is shown as failing (Incidents). Hookline does not disable it automatically; a setting may turn on auto-disable after 5 days of failures (Phase 2).
- Delivery body:

```json
{ "id": "evt_…", "type": "order.shipped", "timestamp": "2026-12-12T08:00:00Z", "data": { … } }
```

## 5. Rules for targets

### 5.1 URL validation

Checked on create and update, and again on each attempt (DNS is not resolved by Hookline, so this checks the URL itself):

- Scheme `https`, or `http` only when the setting `hookline.allowHttp` is on (off by default).
- No user info in the URL. Port any (self-hosted use), but the setting `hookline.httpsPort443Only` may restrict it.
- Host refused when it is `localhost`, ends in `.localhost`, `.local`, or `.internal`, or is an IP literal in a loopback, private, link-local, CGNAT, multicast, or unspecified range (IPv4 and IPv6, including IPv4-mapped IPv6).
- Hookline's own host is refused (a job that calls Hookline would loop).
- A refused URL answers `422 INVALID_TARGET`; at delivery time it fails the message with error `blocked`.

Targets on a private network are reached through Cloudflare Tunnel with a public hostname, never by IP.

### 5.2 Secrets in requests (Phase 2)

Header values and URLs may reference `{{secret:NAME}}`. Secrets are stored sealed, substituted at delivery time, and never shown in the Console, the API, or attempt records (the stored request keeps the placeholder).

## 6. Schedules

- **Kinds**:
  - `once`: one `at` time.
  - `cron`: five fields (`minute hour day-of-month month day-of-week`), with `*`, lists, ranges, steps, and names (`JAN`, `MON`), plus a `timezone` (IANA, default the instance time zone setting). Day-of-month and day-of-week combine with OR when both are restricted (classic cron).
  - `interval`: every N minutes (1–10,080), anchored at `start_at`.
- **Template**: the request (§3.2) plus `queue`, `max_attempts`, `timeout_ms`. A run creates one message of kind `schedule`.
- **States**: `active`, `paused`, `ended` (a `once` schedule after its run, or past `end_at`).
- **Next run** is stored (`next_run_at`) and recomputed after each run and each edit. DST: a local time that does not exist that day runs at the next valid minute; a local time that occurs twice runs once (the first).
- **Missed runs**: if the alarm wakes more than 5 minutes after an occurrence (outage, deploy), that occurrence is recorded as `missed` and not run; only the latest occurrence within the grace window runs. A missed run can be run manually (backfill, Phase 2).
- **Run now**: creates a message from the template immediately, also for a paused schedule (to test it), recorded as a manual run.
- **Overlap**: each run is independent; a slow run does not delay the next.
- No cron parser exists on `main` or any branch: Hookline writes its own (pure module with tests). Local-time conversion follows ruangtim's `recurrence.ts` (`Intl.DateTimeFormat` with `timeZone`).

## 7. Delivery engine

Runs in the plugin's `alarm` hook (Hookline is the project's only alarm plugin). Pattern from qris-bridge (`src/features/gb/callbacks/`) and ruangtim (`scheduler.ts`).

Each alarm round:

1. `ctx.write`: materialize due schedule runs (insert messages, advance `next_run_at`).
2. `ctx.write`: return expired leases to `retrying`; claim up to the free capacity of due messages (respecting queue concurrency and paused queues), set `running` and `lease_until = now + timeout + 30 s`, and record an attempt start.
3. Outside the lock: send the claimed requests in parallel (`Promise.allSettled`), each with `AbortSignal.timeout`, `redirect: 'manual'`, reading at most 4 KiB of the body and cancelling the rest.
4. `ctx.write`: record each attempt's outcome and the message's next state.
5. Repeat 2–4 while due work remains and the round has run less than 25 s; run starter mail (`deliverDue` from `src/features/mail/server.ts`) and the retention purge (§8) within the same round.
6. Set the next alarm at the earliest of: next due message, next schedule run, next lease expiry, `nextMailDue`, next purge. A write that creates due work (new job, publish, run now, retry) sets the alarm to now if it is later.

Never `await` the network inside `write(...)`; never call `ctx.write` inside `write(...)`.

## 8. Retention

- Finished messages (`succeeded`, `failed`, `canceled`) and their attempts are deleted after `hookline.retentionDays` (default 30, range 1–365). Events with no remaining deliveries go with them. Schedule run records follow the same window.
- Purge runs in batches of 500 rows per step inside the alarm, at most once per hour.
- Idempotency records expire after 24 h. Audit log entries are kept 365 days.
- Backups: attempts and idempotency records are `rowlessTables` (they can be large and are not needed after a restore). Messages, events, endpoints, schedules, queues, API keys, and audit log are backed up.

## 9. Audit log

Records: API key created/revoked/rotated, endpoint created/updated/deleted/secret rotated, schedule created/updated/paused/resumed/deleted/run now, queue changes, settings changes, manual retry/cancel/replay (single and bulk). Each row: time, actor (account id or API key id), action, target id, short summary. Not recorded: API job creation and event publishing (they are in the message list).

## 10. Settings (`src/features/hookline/settings.ts`)

| Key | Default | Notes |
|---|---|---|
| `hookline.signingSecret` | generated by the first write that needs it (`init` may not write) | secret; rotate like an endpoint secret |
| `hookline.timezone` | `Asia/Jakarta` | default for schedules and Console times |
| `hookline.retentionDays` | 30 | 1–365 |
| `hookline.maxInFlight` | 20 | 1–50 |
| `hookline.responsePreviews` | true | store the 4 KiB body preview |
| `hookline.allowHttp` | false | allow `http://` targets |
| `hookline.httpsPort443Only` | false | |
| `hookline.alertEmail` | empty | Phase 2: where failure alerts go (starter mail plugin) |

## 11. API (`/api/v1`, `serverApi`)

Authentication: `Authorization: Bearer hk_…`. `read` keys may only `GET`. Errors are JSON in English (external API, as sheetapi does): `{ "error": { "code": "INVALID_TARGET", "message": "…" } }`. Codes: `UNAUTHORIZED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `VALIDATION_FAILED` 422, `INVALID_TARGET` 422, `IDEMPOTENCY_CONFLICT` 409, `INVALID_STATE` 409, `RATE_LIMITED` 429 (Phase 2), `PAYLOAD_TOO_LARGE` 413. Lists are newest first with cursor pagination (`?cursor=&limit=`, limit ≤ 100). Times are ISO 8601 UTC.

| Method and path | Does |
|---|---|
| `POST /jobs` | create a job: request (§3.2), `queue?`, `run_at?` or `delay_seconds?` (≤ 365 days), `max_attempts?`, `timeout_ms?`, `metadata?` (≤ 16 string pairs) → `202` with the job |
| `POST /jobs/batch` | up to 100 jobs, all or nothing |
| `GET /jobs` | filter `status`, `queue`, `kind`, `created_after`, `created_before` |
| `GET /jobs/:id` | job with its last attempt |
| `GET /jobs/:id/attempts` | all attempts |
| `POST /jobs/:id/cancel` | from `scheduled`, `pending`, `retrying` |
| `POST /jobs/:id/retry` | from `failed`, `canceled` |
| `POST /jobs/bulk-retry`, `POST /jobs/bulk-cancel` | by filter (status, queue, time range), at most 1,000 per call; returns the count |
| `GET /queues`, `PUT /queues/:name`, `DELETE /queues/:name` | list; create or set `concurrency`/`paused`; delete an empty queue |
| `POST /events` | publish (§4) |
| `GET /events`, `GET /events/:id` | event with its deliveries |
| `GET /endpoints`, `POST /endpoints`, `PATCH /endpoints/:id`, `DELETE /endpoints/:id` | manage endpoints (`write` key; secret returned on create) |
| `POST /endpoints/:id/test` | send `hookline.test` |
| `POST /endpoints/:id/rotate-secret` | §4 |
| `POST /deliveries/:id/replay` | §4 |
| `GET /schedules`, `POST /schedules`, `GET /schedules/:id`, `PATCH /schedules/:id`, `DELETE /schedules/:id` | manage schedules; `PATCH { paused }` pauses and resumes |
| `POST /schedules/:id/run` | run now |
| `GET /schedules/:id/runs` | run history |
| `GET /health` | no auth: `{ ok: true }` |

A job/delivery/run is the same message resource in responses: `{ id, kind, status, queue, request: { url, method, headers }, run_at, attempts, max_attempts, next_attempt_at, last_attempt, schedule_id?, event_id?, endpoint_id?, metadata, created_at, finished_at }`. Request bodies are returned only by `GET /jobs/:id`.

## 12. Console (`/app`, Indonesian UI)

`src/project/config.ts`: `areas: 'combined'`; disabled plugins `notes`, `home`, `mcp` (until Phase 2 MCP). Hookline serves `/` (redirect to `/app` or the login page). Session APIs for the Console live under `routes/api/hookline/*` (members) and `routes/api/admin/hookline/*` (admin only); they call the same `server.ts` functions as `/api/v1`.

| Page | Contents |
|---|---|
| **Ringkasan** | last 24 h: delivered, failed, retrying, running; upcoming schedule runs; failing endpoints; failed messages needing attention |
| **Jobs** | table (status, kind, queue, URL, attempts, next attempt, created), filters, bulk retry/cancel; detail: request, attempts timeline with status, duration, headers and body preview, actions retry/cancel/clone as new job |
| **Webhooks** | endpoints (status, filter, last delivery, failing badge), endpoint detail (deliveries, test, rotate secret, reveal secret for admin); events list and event timeline (each endpoint's delivery and attempts, replay) |
| **Jadwal** | list (kind, rule in words, next run, last result, paused), form with a cron preview showing the next 5 runs in the chosen time zone, run now, run history |
| **Antrian** | queues with counts per state, concurrency, pause/resume |
| **Insiden** (Phase 2) | failing endpoints, repeated job failures by target host, missed schedule runs |
| **API Key** (admin) | create (name, scope), shown once, revoke, rotate, last used |
| **Log Audit** (admin) | §9 |
| **Pengaturan** (admin) | §10, plus "Cara pakai": cURL examples and signature verification snippets |

Phase 1 refreshes on navigation and with a refresh button; Phase 2 pushes changes over a WebSocket (plugin `fetch` and `afterWrite`, as qris-bridge does).

## 13. Data (tables `hookline_*`, migration `hookline_0001_init`)

| Table | Key columns |
|---|---|
| `hookline_api_keys` | id, name, scope, key_hash (unique), prefix (first 8 chars, for display), created_by, created_at, last_used_at, revoked_at |
| `hookline_queues` | name (pk), concurrency, paused, created_at |
| `hookline_messages` | id (`msg_…`), kind, status, queue, url, method, headers_json, body, run_at, next_attempt_at, lease_until, attempts, max_attempts, timeout_ms, metadata_json, schedule_id, run_id, event_id, endpoint_id, created_by (key or account), created_at, finished_at. Indexes: (status, next_attempt_at), (queue, status), (created_at), (event_id), (endpoint_id, created_at), (schedule_id) |
| `hookline_attempts` (rowless) | id, message_id, number, started_at, duration_ms, status_code, error, response_headers_json, response_preview |
| `hookline_endpoints` | id (`ep_…`), url, description, event_types_json, enabled, secret_sealed, old_secret_sealed, old_secret_until, created_at, updated_at |
| `hookline_events` | id (`evt_…`), type, payload, idempotency_key (unique, nullable), created_at |
| `hookline_schedules` | id (`sch_…`), name, kind, cron, interval_minutes, at, timezone, start_at, end_at, status, request template columns, queue, max_attempts, timeout_ms, next_run_at, created_at, updated_at |
| `hookline_runs` | id, schedule_id, due_at, state (`created`, `missed`, `manual`), message_id, created_at |
| `hookline_idempotency` (rowless) | key (pk), request_hash, resource_type, resource_id, expires_at |
| `hookline_audit` | id, at, actor_type, actor_id, action, target_id, summary |

Ids: prefix + 20 random base32 characters. RPC methods prefixed `hookline…`.

## 14. Out of scope

Multi-tenant workspaces, plans, quotas, billing, a customer webhook portal, AWS destinations, workflow engine, AI batch jobs, SDK/CLI/GitHub Actions packages, and FIFO guarantees. A separate npm SDK can come later; the API is plain HTTP and Standard Webhooks so existing libraries verify signatures.
