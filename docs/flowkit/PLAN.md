# Flowkit Implementation Plan

Contract: [SPEC.md](SPEC.md). Session status: [HANDOFF.md](HANDOFF.md).

## Phase 0 — Project Setup & Planning

- [x] Create `usecase/flowkit` branch and sibling worktree `../websiap-starterkit-flowkit`.
- [x] Run `bun run init-project flowkit` (`Worker: flowkit`, `FlowkitDb` in `src/durable-objects.ts` and `wrangler.jsonc`).
- [x] Author `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, and `AGENTS.project.md`.
- [x] Add `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, disable `home` and `notes`) and `src/project/installer.json` (`title`, Indonesian `description`) when Phase 1 plugin routes are ready.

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

- [x] **2.1 Management API routes**: CRUD under `routes/api/flowkit/` for catalog, folders, flows, steps (add/update/delete), test-step execution, executions list/detail, connections CRUD, and datastore CRUD.
- [x] **2.2 Project config & landing**: Added `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, disabled `home`, `notes`), `src/project/installer.json`, and public `/` landing page (`routes/public/index.tsx`).
- [x] **2.3 Flows list & Editor UI (`/app/flows`, `/app/flows/:id`)**:
  - `FlowsPage.tsx`: folder filter, search, active/paused switch, create folder & flow dialogs, delete confirm.
  - `FlowEditorPage.tsx`: vertical step-by-step editor, trigger/action picker dialog, step inspector with dynamic fields, clickable `{{variable}}` chips from prior steps' `last_test`, **Uji langkah**, webhook URL copy, and encrypted hook secret dialog.
- [x] **2.4 Executions, Connections & Datastore UI**:
  - `ExecutionsPage.tsx`: filter by flow & status, table + `DetailDrawer` inspecting per-step inputs/outputs/errors.
  - `ConnectionsPage.tsx`: masked credentials table + `FormSheet` creation + delete guard.
  - `DatastorePage.tsx`: key-value JSON table + create/edit/delete dialogs.
- [x] **2.5 Automated verification**: Added `src/features/flowkit/routes.test.ts`; passed `bun run init-project --check`, `bun run check`, `bun run build`, and `bun run test` (62 files, 597 passed).
- [x] Browser smoke test (desktop + 390 px mobile) on local dev server (`admin` / `Password123!@#`) via `ego-browser`: verified landing, folder/flow creation, step editor, variable chip insertion, live sync webhook (`200 { ok: true, upper_id: "LIVE-999" }`), execution detail drawer, masked connections, datastore, Flowkit settings, and zero horizontal overflow at 390 px. Fixed step auto-selection race, variable chip depth/focus preservation, and duplicate `(JSON)` label.

## Phase 3 — High-Value External Integrations (Reuse Sibling Branches)

- [x] **3.1 Telegram Bot**: Webhook trigger (`newMessage`, auto-verifying `X-Telegram-Bot-Api-Secret-Token`) + `sendMessage` & `sendPhoto` actions (`apps/messaging.ts`).
- [x] **3.2 WhatsApp (Cloud API & GOWA)**: Webhook trigger (`incomingMessage` parsing both Meta Cloud API and GOWA, ignoring `is_from_me`/groups) + `sendMessage` action (`apps/messaging.ts`).
- [x] **3.3 Email (SMTP)**: `sendEmail` action reusing starter `@/features/mail/smtp` & `mime` (`cloudflare:sockets` port 465/587) with both zero-config app SMTP fallback and optional per-connection custom SMTP (`apps/messaging.ts`).
- [x] **3.4 Google Sheets**: Service Account RS256 JWT auth via WebCrypto (`apps/data-ai.ts`, adapted from `usecase/sheetapi`) + `appendRow`, `lookupRows`, `updateRow`, and `newRow` polling trigger.
- [x] **3.5 AI (OpenAI / Anthropic / OpenRouter)**: `chatCompletion` and `structuredExtract` via direct `fetch()` without LangChain (`apps/data-ai.ts`, adapted from `usecase/sapabot`).
- [x] **3.6 RSS & Slack/Discord**: Zero-dependency RSS 2.0 / Atom XML parser (`newFeedItem` polling trigger wired to `poll_tick` + `flowkit_poll_seen` dedup) + Slack (`sendWebhookMessage`, `sendChannelMessage`) & Discord (`sendWebhookMessage`).
- [x] **3.7 Verification**: Added `src/features/flowkit/integrations.test.ts` (mocked Telegram, GOWA, OpenAI, RS256 Google OAuth/Sheets, RSS dedup, Slack, Discord); passed `init-project --check`, `bun run check`, `bun run test`, and `bun run build` (`301.07 kB` gzip Worker).

## Phase 4 — Extended Platform Features (Post-MVP)

- [x] **4.1 Public Forms trigger**: Built-in `form` app (`apps/forms.ts`) + zero-JS SSR public form at `/f/:token` (`routes/public/f/[token].tsx`) with server-side validation and direct flow execution (`flowkitHandleFormSubmit`).
- [x] **4.2 Flow JSON export/import & starter templates**: Portable JSON export (`buildFlowExport`, stripping tokens/secrets/connections), `POST /api/flowkit/flows/import`, 4 curated Indonesian starter templates (`templates.ts`), and **Template & Impor** dialog on `/app/flows` + **Ekspor JSON** button in Flow Editor.
- [x] **4.3 Live execution updates via WebSocket**: Hibernatable Durable Object WebSockets (`live.ts`, `init`/`fetch` hooks, `/api/flowkit/ws`) pushing `execution_updated` events to `/app/executions` with automatic refresh and `● Live` badge.
- [x] **4.4 MCP server tools (`tools.ts`)**: Exposes `flowkit.listFlows`, `flowkit.listExecutions`, and `flowkit.triggerFlow` through the starter's MCP server with ownership isolation and Indonesian consent lines.
- [x] **4.5 Safe AST expression action**: Eval-free recursive-descent parser & evaluator (`apps/expression.ts`) supporting arithmetic, comparisons, logic, ternary, nullish `??`, and pure built-in functions while blocking prototype traversal.
- [x] **4.6 Verification**: Added `src/features/flowkit/phase4.test.ts`; passed `init-project --check`, `bun run check`, `bun run build` (`310.25 kB` gzip Worker), and full `bun run test`.
