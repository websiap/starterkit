# Flowkit Implementation Plan

Contract: [SPEC.md](SPEC.md). Session status: [HANDOFF.md](HANDOFF.md).

## Phase 0 — Project Setup & Planning

- [x] Create `usecase/flowkit` branch and sibling worktree `../websiap-starterkit-flowkit`.
- [x] Run `bun run init-project flowkit` (`Worker: flowkit`, `FlowkitDb` in `src/durable-objects.ts` and `wrangler.jsonc`).
- [x] Author `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, and `AGENTS.project.md`.
- [ ] Add `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, disable `home` and `notes`) and `src/project/installer.json` (`title`, Indonesian `description`) when Phase 1 plugin routes are ready.

## Phase 1 — Core Schema, Encryption, Variable Resolver & Flow Engine

- [x] **1.1 Plugin skeleton & schema**: Create `src/features/flowkit/plugin.ts` with `flowkit_0001_init` migration, `settings.ts` (retention days, HTTP timeout, max steps, min schedule interval), and `contract.ts` (types & validators).
- [x] **1.2 Crypto & Connection storage**: Reuse WebCrypto helpers (`usecase/qris-bridge` `crypto.ts` + starter `@/features/settings/crypto` `SETTINGS_KEY` AES-GCM) for encrypted `flowkit_connections` and `hook_secret_enc`. Verified with Workerd tests ensuring secrets are never returned in API responses.
- [x] **1.3 Template variable resolver**: Build pure, eval-free `{{stepId.path}}` resolver (`template.ts`) supporting native type preservation, string interpolation, bracket access, and prototype-traversal blocking.
- [x] **1.4 App registry & 7 Core Built-in Apps** (`apps/`):
  - `webhook` (`catchRawWebhook`, `respondWith`)
  - `scheduler` (`everyNMinutes`, `everyHour`, `everyDay`, `everyWeek`)
  - `http` (`customRequest` with SSRF guard + timeout)
  - `filter` (`continueIf` — adapted from `usecase/mailbox` `mailbox-rules`)
  - `formatter` (`text`, `number`, `dateTime`, `json`)
  - `delay` (`delayFor`, `delayUntil`)
  - `datastore` (`getValue`, `setValue`, `deleteValue`)
- [x] **1.5 Linear Flow Engine & Job Queue (`alarm`)**:
  - Implement linear step runner (`engine.ts`) using `steps(...)` RPC (network outside write lock).
  - Implement `flowkit_jobs` queue + chunked `Db.alarm()` dispatcher (max 3 jobs / 30 subrequests per tick, stuck-lease reclaim, retry backoff, daily execution pruning).
  - Wire `serverApi: { prefix: '/api/hooks', cors: true }` for `ALL /api/hooks/:token` (sync & async modes, secret/HMAC-SHA256 verification, draft test payload capture).
- [x] **1.6 Workerd tests**: End-to-end tests in `src/features/flowkit/flowkit.test.ts` plus full suite (`64 files, 618 passed`), including `tests/backup-lock.test.ts`, `bun run check`, `bun run build`, and `bun run init-project --check`.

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
