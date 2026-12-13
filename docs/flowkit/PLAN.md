# Flowkit Implementation Plan

Contract: [SPEC.md](SPEC.md). Session status: [HANDOFF.md](HANDOFF.md).

## Phase 0 — Project Setup & Planning

- [x] Create `usecase/flowkit` branch and sibling worktree `../websiap-starterkit-flowkit`.
- [x] Run `bun run init-project flowkit` (`Worker: flowkit`, `FlowkitDb` in `src/durable-objects.ts` and `wrangler.jsonc`).
- [x] Author `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, and `AGENTS.project.md`.
- [ ] Add `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, disable `home` and `notes`) and `src/project/installer.json` (`title`, Indonesian `description`) when Phase 1 plugin routes are ready.

## Phase 1 — Core Schema, Encryption, Variable Resolver & Flow Engine

- [ ] **1.1 Plugin skeleton & schema**: Create `src/features/flowkit/plugin.ts` with `flowkit_0001_init` migration, `settings.ts` (retention days, HTTP timeout), and `contract.ts` (types & validators).
- [ ] **1.2 Crypto & Connection storage**: Reuse WebCrypto helpers (`usecase/qris-bridge` `crypto.ts` + starter `SETTINGS_KEY` AES-GCM pattern) for encrypted `flowkit_connections` and `hook_secret_enc`. Add unit tests ensuring secrets are never returned in API responses.
- [ ] **1.3 Template variable resolver**: Build pure, eval-free `{{stepId.path}}` resolver supporting native type preservation and string interpolation, with thorough edge-case tests.
- [ ] **1.4 App registry & 7 Core Built-in Apps**:
  - `webhook` (`catchRawWebhook`, `respondWith`)
  - `scheduler` (`everyNMinutes`, `everyHour`, `everyDay`, `everyWeek`)
  - `http` (`customRequest` with SSRF guard + timeout)
  - `filter` (`continueIf` — adapted from `usecase/mailbox` `mailbox-rules`)
  - `formatter` (`text`, `number`, `dateTime`, `json`)
  - `delay` (`delayFor`, `delayUntil`)
  - `datastore` (`getValue`, `setValue`, `deleteValue`)
- [ ] **1.5 Linear Flow Engine & Job Queue (`alarm`)**:
  - Implement `iterateSteps` runner using `steps(...)` RPC (network outside write lock).
  - Implement `flowkit_jobs` queue + chunked `Db.alarm()` dispatcher (adapted from `usecase/sapabot` `automation/runner.ts` and `usecase/qris-bridge` `bridge.ts`), including delay resume, cron reschedule, stuck-lease reclaim, and retry backoff.
  - Wire `serverApi: { prefix: '/api/hooks', cors: true }` for `ALL /api/hooks/:hookToken` (sync & async modes, secret/HMAC verification, test payload capture).
- [ ] **1.6 Workerd tests**: End-to-end tests in `src/features/flowkit/*.test.ts` covering webhook sync/async, filter stop, formatter transforms, HTTP action (mocked `fetch`), delay + `alarm()` resume, scheduler tick, datastore CRUD, ownership isolation (404), and `tests/backup-lock.test.ts`.

## Phase 2 — Dashboard UI (`/app`) & Project Config

- [ ] **2.1 Management API routes**: CRUD for folders, flows, steps (add/update/reorder/delete), test-step execution, executions list/detail, connections CRUD + test, datastore CRUD, and app catalog metadata endpoint.
- [ ] **2.2 Project config & landing**: Add `src/project/config.ts` (`areas: 'combined'`, disable `home`, `notes`), `src/project/installer.json`, and minimal public `/` page (redirect or product landing).
- [ ] **2.3 Flows list & Editor UI (`/app/flows`, `/app/flows/:id`)**:
  - Flows list with folder filter, active/paused switch, search, and **Buat alur**.
  - Vertical step-by-step editor: trigger + action cards, step inspector (`FormSheet` or side panel), app/action selector, dynamic parameter form, `{{variable}}` picker populated from previous steps' `last_test_json`, **Uji langkah**, and webhook URL copy.
- [ ] **2.4 Executions, Connections & Datastore UI**:
  - `/app/executions`: `DataTable` + `DetailDrawer` inspecting per-step inputs/outputs/errors.
  - `/app/connections`: Credential drawer, masked view, test connection, delete guard.
  - `/app/datastore`: Key-value table with create/edit/delete dialogs.
- [ ] **2.5 Verification**: Run `bun run init-project --check`, `bun run check`, `bun run test`, `bun run build`, and browser smoke test (desktop + 390 px mobile) using `admin` / `Password123!@#`.

## Phase 3 — High-Value External Integrations (Reuse Sibling Branches)

- [ ] **3.1 Telegram Bot**: Webhook trigger + `sendMessage` / `sendPhoto` (adapt from `usecase/sapabot` & `usecase/server-manager`, include `stubTelegram` tests).
- [ ] **3.2 WhatsApp (Cloud API & GOWA)**: Webhook trigger + send message (adapt from `usecase/sapabot`).
- [ ] **3.3 Email (SMTP + optional Email Routing)**: Outbound `sendEmail` reusing starter `mail` SMTP client; evaluate inbound `email` hook trigger (adapt from `usecase/mailbox`).
- [ ] **3.4 Google Sheets**: Service Account JWT auth via WebCrypto + `appendRow`, `lookupRows`, `updateRow`, `newRow` polling trigger (adapt from `usecase/sheetapi`).
- [ ] **3.5 AI (OpenAI / Anthropic / OpenRouter)**: `chatCompletion` and `structuredExtract` via direct `fetch()` (adapt from `usecase/sapabot` `agent/provider.ts`).
- [ ] **3.6 RSS & Slack/Discord**: Polling `newFeedItem` (with `flowkit_poll_seen` dedup) and Slack/Discord webhook/message actions.

## Phase 4 — Extended Platform Features (Post-MVP)

- [ ] Public Forms trigger (`/f/:slug` SSR page + public submission endpoint).
- [ ] Flow JSON export/import and starter templates.
- [ ] Live execution feed via WebSocket (`afterWrite` pattern from `usecase/qris-bridge`).
- [ ] MCP server tools (`tools.ts`) to trigger selected flows from AI clients.
- [ ] Safe AST expression action (no `eval`) for lightweight data transformations.
