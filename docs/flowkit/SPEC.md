# Flowkit Specification

Self-hosted workflow automation built on Cloudflare Workers (Free plan) and Durable Object SQLite, inspired by Automatisch / Zapier. See [PLAN.md](PLAN.md) for phased delivery and [HANDOFF.md](HANDOFF.md) for current session status.

## 1. Product Model

- **Target**: Solo developers, small teams, and self-hosters who want Zapier/Automatisch-style automation without running PostgreSQL, Redis, or BullMQ.
- **Language**: UI copy and dashboard API error messages are in Indonesian. External webhook/API responses (`/api/hooks/*`), code, comments, and docs are in English.
- **Areas**: `areas: 'combined'` in `src/project/config.ts`. Starter plugins `notes` and `home` are disabled so `flowkit` owns `/`, `/app`, and `/admin` landing views while keeping `auth`, `settings`, `backup`, `site`, `brand`, `mail`, and `mcp`.
- **Ownership**: Every flow, folder, connection, datastore entry, and execution belongs to a `user_id` (`REFERENCES users(id) ON DELETE CASCADE`). Ownership is enforced in `server.ts`; records owned by another user return `404`.
- **Execution model**: Linear step-by-step pipeline (1 trigger step followed by ordered action steps), matching Automatisch's core engine (`iterateSteps`). A **Filter** step stops remaining steps when its condition does not match; a **Delay** step suspends execution and resumes at a later timestamp via the job queue.

## 2. Core Concepts

| Entity | Purpose |
|---|---|
| **App / Connector** | A code-defined integration in `src/features/flowkit/apps/` declaring auth schema, triggers (webhook or polling/schedule), and actions. Pure `fetch()` + WebCrypto — no heavy Node SDKs. |
| **Connection** | A user's saved credentials for an app (API key, Bot token, Bearer token, Basic auth, Service Account JSON, or OAuth2 tokens). Encrypted at rest with AES-GCM using `SETTINGS_KEY`; never returned to the browser. |
| **Folder** | Optional grouping for a user's flows. Deleting a folder unassigns its flows (`ON DELETE SET NULL`). |
| **Flow** | A named workflow (`draft` / `active` / `paused`) with a unique unguessable webhook token (`hook_token`) and an ordered list of steps. |
| **Step** | Either `type = 'trigger'` (position 0) or `type = 'action'` (position 1..N). Stores `app_key`, `action_key`, optional `connection_id`, JSON `parameters`, and optional `last_test_output` for the variable picker. |
| **Execution & Execution Step** | Immutable log of one flow run (`queued` / `running` / `waiting` / `succeeded` / `filtered` / `failed`), with per-step resolved inputs, outputs, error message, and duration. Subject to retention pruning (default 30 days, configurable in settings). |
| **Job Queue** | SQLite table `flowkit_jobs` driven by the Durable Object `alarm` hook. Replaces Redis/BullMQ for async webhooks, cron schedules, polling triggers, delayed flow resumes, and maintenance pruning. |
| **Datastore** | Per-user key-value store (`flowkit_datastore`) accessible from flows via the built-in `datastore` app (`get`, `set`, `delete`) and viewable in `/app/datastore`. |

## 3. Execution Engine & Cloudflare Free Plan Constraints

Flowkit is designed around Cloudflare Workers Free plan limits (10 ms CPU per invocation, 50 subrequests per invocation, 128 MB RAM, 3 MiB compressed bundle, 1 Durable Object SQLite `Db`).

### 3.1 Backup Write Lock & `steps(...)`
- External network calls (`fetch`) **never** run inside `write(...)`.
- Flow execution uses `steps(...)` RPC methods and the `alarm` hook: each DB transition (claim job, record step output, schedule next job) runs in a short `ctx.write(...)` transaction, while HTTP requests execute outside the lock.

### 3.2 Job Queue & Single DO `alarm`
- Adapted from `usecase/sapabot` (`automation/runner.ts` + `jobs.ts`) and `usecase/qris-bridge` (`bridge.ts` + `callbacks/`).
- Job kinds:
  - `webhook_run`: execute a flow from a queued async webhook payload.
  - `resume_flow`: resume a paused execution at `resume_step_id` after a `delay` step.
  - `schedule_tick`: fire a `scheduler` trigger and enqueue its next occurrence.
  - `poll_tick`: poll an external source (e.g., RSS, Google Sheets), deduplicate via `flowkit_poll_seen`, run the flow for each new item (capped per tick), and enqueue the next poll.
  - `prune_executions`: daily cleanup of expired execution logs and old poll cursor entries.
- **Chunking**: Each `Db.alarm()` invocation processes at most **3 jobs** (or stops early once a subrequest budget of 30 `fetch` calls is reached). If more due jobs remain, it immediately sets the next alarm for `Date.now() + 200` ms; otherwise it schedules the alarm for `MIN(run_at)` of pending jobs.
- **Stuck job recovery**: Claimed jobs carry a `claimed_at` lease; claims older than 2 minutes are reclaimed on the next alarm tick.
- **Retry**: Transient network/5xx errors on `webhook_run` / `resume_flow` retry with exponential backoff up to 3 attempts (configurable per flow in later phases); permanent 4xx errors fail immediately.

### 3.3 Template Variable Resolver (No `eval`)
- Parameters support `{{stepId.path.to.value}}` interpolation (plus `{{trigger.body.email}}` alias for position 0).
- Implemented as a pure, safe AST/path resolver (dot & numeric index traversal) — **never** `eval()` or `new Function()`.
- If an entire parameter value is a single `{{...}}` expression, its native JSON type (object, array, number, boolean) is preserved; if embedded in text, it is stringified.

### 3.4 Webhooks (`serverApi`)
- Registered under `serverApi: { prefix: '/api/hooks', cors: true }`.
- Endpoint: `ALL /api/hooks/:hookToken` (accepts GET, POST, PUT, PATCH, DELETE; JSON, form-urlencoded, or raw text up to 512 KiB).
- Optional per-trigger verification: static header secret or HMAC-SHA256 signature (`usecase/qris-bridge` `crypto.ts` pattern).
- **Async mode (default)**: Enqueues `webhook_run`, schedules alarm, and returns `202 Accepted` with `{ ok: true, queued: true }`.
- **Sync mode (`workSynchronously = true`)**: Runs the flow inline via `steps(...)` (disallowing `delay` steps) and returns the output of the `webhook.respondWith` action (`statusCode`, `headers`, `body`), or `200 { ok: true }` if none. If a `filter` step stops the flow, returns `422`.
- **Test listen mode**: When a user clicks **Uji trigger** on a webhook trigger, the last received webhook payload for that flow is stored as a test sample so they can map variables without activating the flow.

### 3.5 Security & SSRF Protection
- `http.customRequest` and webhook actions block loopback, private RFC1918, link-local (`169.254.0.0/16`), and metadata hostnames, enforce `https://` (or configurable in dev), and apply a per-request timeout (`AbortSignal.timeout(15_000)`).
- Connection secrets are encrypted with `SETTINGS_KEY` (AES-GCM, versioned ciphertext) and never appear in execution logs or API responses.

## 4. App / Connector Catalog (Phased)

### Phase 1 — Built-in Core Apps (No external credentials required)
1. **`webhook`**: Trigger `catchRawWebhook` (sync/async), Action `respondWith`.
2. **`scheduler`**: Triggers `everyNMinutes` (min 5m on Free plan), `everyHour`, `everyDay`, `everyWeek`.
3. **`http`**: Action `customRequest` (method, URL, headers, query params, JSON/form/raw body, basic/bearer auth).
4. **`filter`**: Action `continueIf` (AND/OR rules: equals, not equals, contains, startsWith, endsWith, greaterThan, lessThan, exists, isEmpty, regex — adapted from `usecase/mailbox` `mailbox-rules`).
5. **`formatter`**: Actions `text` (lowercase, uppercase, trim, replace, split, base64, URL encode, extract email/number, default value), `number` (math, format, random), `dateTime` (now, format, add/subtract, timezone), `json` (parse, stringify, pick).
6. **`delay`**: Actions `delayFor` (minutes/hours/days), `delayUntil` (ISO timestamp).
7. **`datastore`**: Actions `getValue`, `setValue`, `deleteValue`.

### Phase 2 — High-Value External Apps (Reusing sibling `usecase/*` patterns)
8. **`telegram`**: Trigger `newMessage` (webhook), Actions `sendMessage`, `sendPhoto` (reuse `usecase/sapabot` + `usecase/server-manager` `telegram.ts`).
9. **`whatsapp`**: Cloud API & GOWA trigger/send (reuse `usecase/sapabot` `channels/whatsapp.ts`, `channels/gowa.ts`).
10. **`email`**: Outbound `sendEmail` (reuse starter `mail` SMTP client); optional inbound `newEmail` trigger via Cloudflare Email Routing `email` hook (reuse `usecase/mailbox`).
11. **`sheets`** (Google Sheets): Auth via Google Service Account JSON (reuse `usecase/sheetapi` `google-auth.ts` WebCrypto JWT), Actions `appendRow`, `lookupRows`, `updateRow`, Trigger `newRow` (polling).
12. **`ai`** (OpenAI / Anthropic / OpenRouter): Action `chatCompletion` & `structuredExtract` via direct `fetch()` (reuse `usecase/sapabot` `agent/provider.ts`).
13. **`rss`**: Trigger `newFeedItem` (polling + lightweight XML parser without Node deps).
14. **`slack` / `discord`**: Actions `sendWebhookMessage` / `sendChannelMessage`.

### Phase 3 — Extended Platform Features
- **Public Forms trigger**: Hono SSR form at `/f/:slug` (`routes/public/f/[slug].tsx`) submitting to an `access = 'public'` endpoint that triggers a flow.
- **Flow JSON Export / Import & Starter Templates**.
- **Live Execution Updates**: WebSocket push from `afterWrite` (pattern from `usecase/qris-bridge`).
- **MCP Integration (`tools.ts`)**: Expose selected flows (with a `mcp` trigger/respond step) as MCP tools.
- **Safe Expression Action**: Pure AST evaluator (JEXL/JSONata subset) as a safe alternative to custom JS.

## 5. Explicit Non-Goals

- **No arbitrary JavaScript execution (`isolated-vm` / `code` app)**: Blocked by `workerd` (no native C++ addons, no `eval`/`new Function`). Replaced by `formatter` + Phase 3 safe AST expressions.
- **No SAML SSO**: Starter provides password + Google OAuth.
- **No custom HTTP proxy (`HTTP_PROXY`) or SMTP port 25**: Unsupported by Cloudflare Workers.
- **No Node-only database/RPC drivers (`pg`, `xmlrpc`, `langchain`)**: All connectors must be Workers-native `fetch()` or `cloudflare:sockets`.
- **No multi-branch DAG editor in v1**: Linear steps + Filter cover the vast majority of automations while keeping the UI and execution model simple.

## 6. Database Schema (`flowkit_0001_init`)

All tables live in `src/features/flowkit/plugin.ts` (`after: ['auth', 'settings']`):

- `flowkit_folders (id, user_id, name, created_at)`
- `flowkit_connections (id, user_id, app_key, name, credentials_enc, meta_json, created_at, updated_at)`
- `flowkit_flows (id, user_id, folder_id, name, status, hook_token, hook_secret_enc, created_at, updated_at)`
- `flowkit_steps (id, flow_id, position, type, app_key, action_key, name, connection_id, parameters_json, last_test_json, created_at, updated_at)`
- `flowkit_executions (id, flow_id, user_id, status, trigger_source, started_at, finished_at, error)`
- `flowkit_execution_steps (id, execution_id, step_id, position, app_key, action_key, status, input_json, output_json, error, started_at, finished_at)`
- `flowkit_jobs (id, kind, flow_id, execution_id, step_id, payload_json, status, attempts, run_at, claimed_at, last_error, created_at)`
- `flowkit_poll_seen (step_id, item_key, seen_at)` — composite PK `(step_id, item_key)`
- `flowkit_datastore (user_id, key, value_json, updated_at)` — composite PK `(user_id, key)`

`rowlessTables`: `['flowkit_poll_seen']` (executions and active jobs stay backed up; retention pruning keeps execution volume bounded).

## 7. User Experience (`/app`)

| Route | Label | Purpose |
|---|---|---|
| `/app` → `/app/flows` | **Alur** | List of user's flows with folder filter, active/paused toggle, last run status, and **Buat alur** button. |
| `/app/flows/:id` | **Editor Alur** | Vertical step-by-step builder: Trigger card → `+ Tambah langkah` → Action cards. Each step opens an inspector (app/action picker, connection picker, parameter form with `{{variable}}` inserter, and **Uji langkah**). Header has flow name, status switch, and webhook URL copy. |
| `/app/executions` | **Riwayat** | Paginated `DataTable` of executions (filter by flow & status) with `DetailDrawer` showing every step's input JSON, output JSON, duration, and error. |
| `/app/connections` | **Koneksi** | Manage saved app credentials with masked display, **Uji koneksi**, and delete protection warning if used by active flows. |
| `/app/datastore` | **Datastore** | View, add, edit, and delete per-user key-value entries used by flows. |
| `/admin/settings` | **Pengaturan** | Starter settings + Flowkit settings (execution retention days, default HTTP timeout, max steps per flow). |
