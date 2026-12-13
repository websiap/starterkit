# SapaBot — Implementation Plan

Phased checklist for `usecase/sapabot`. Read `docs/sapabot/SPEC.md` and `AGENTS.project.md` before starting any phase.
Every phase ends with `bun run check`, `bun run test`, `bun run init-project --check`, and a manual browser pass (desktop + mobile) before moving on.

---

## Phase 0: Project Setup & Skeleton
- [x] Run `bun install` and `bun run init-project sapabot` in `../websiap-starterkit-sapabot`
- [x] Configure `src/project/config.ts`: `appName: 'SapaBot'`, `areas: 'combined'`, disable starter `home` and `notes`
- [x] Configure `src/durable-objects.ts`: export `Db as SapabotDb` and `SapabotAgent`
- [x] Configure `wrangler.jsonc`: `SapabotDb` (v1), `SapabotAgent` (v2), optional `AI` and `VECTORS` bindings
- [x] Add `src/project/env.d.ts` and `src/project/installer.json` (with Indonesian title & description + Vectorize index shape)
- [x] Create skeleton `src/features/sapabot/{plugin.ts,client.ts,contract.ts,server.ts,settings.ts}` and placeholder `/app` + public landing page
- [x] Verify `bun run check`, `bun run test`, and `bun run init-project --check`

## Phase 1: Core Data, Settings, LLM Client & Playground
- [x] Migration `sapabot_0001_core`: `sb_conversations`, `sb_messages`, `sb_leads`, `sb_tickets`, `sb_catalog`, `sb_ai_prices`, `sb_rate`
- [x] Settings (`settings.ts`): Identitas & Niche, Penyedia AI (Anthropic / OpenAI-compatible / xAI + encrypted API key + optional AI Gateway + monthly budget), Bot behavior (tone, bufferSeconds, maxChunks, interChunkDelayMs, temperature, botPaused, disabledTools, customInstructions, systemPromptOverride, escalationKeywords)
- [x] Multi-provider LLM client (`agent/client.ts` & `agent/provider.ts`): Anthropic (with prompt caching), OpenAI-compatible, xAI, tier auto-selector (`fast`/`smart` with Indonesian & English frustration keywords), jittered retry + cross-provider failover, Budget Guard, token cost calculation (`pricing.ts`)
- [x] Connection test endpoint (`POST /api/admin/sapabot/ai/test`) & Playground ("Uji bot") in `/app/agent` (reusing `usecase/feedback` `AiPlayground` pattern)
- [x] Tests: provider resolution, tier auto-selection, failover, budget guard, cost accounting

## Phase 2: Hybrid Knowledge Base & Catalog
- [x] Migration `sapabot_0002_kb`: `sb_kb_docs`, `sb_kb_chunks`, `sb_kb_chunks_fts` (FTS5 storing own text), plus rowless `sb_chunk_vectors` & `sb_vector_deletes`
- [x] Chunking & FTS5 search (`kb/docs.ts`, `kb/search.ts`)
- [x] Optional Workers AI + Vectorize layer (`kb/vectors.ts`, `kb/semantic.ts`) with `setVectorStoreDouble` and RRF rank fusion (`fuseRanked`, adapted from `usecase/feedback`)
- [x] Web crawler (`kb/crawl.ts`) to import business website pages into KB
- [x] CRUD API & UI for `/app/kb` (documents, web import, reindex, semantic status card) and `/app/catalog` (products/services)
- [x] Tests: KB CRUD, FTS5 search, hybrid rank fusion with vector double, catalog CRUD

## Phase 3: Agent Engine (`SapaBotAgent`), Tools & MVP Channels (Telegram, WA Cloud, GOWA)
- [x] Implement `SapabotAgent` Durable Object (`agent/agent.ts`):
  - Per-user debounce buffer (`pendingMessages` + `setAlarm` + stranded-alarm rescue)
  - Owner intervention pause (1h) & anti-spam guard (3x repeat → 1h cooldown, daily cap → polite farewell + 12h cooldown)
  - Media preprocessing: Whisper voice transcription (`@cf/openai/whisper-large-v3-turbo` via `env.AI`) + multimodal image input
  - Multi-round tool loop (max 6 steps), customer facts injection, learned lessons injection, natural reply chunker (`replies/chunker.ts`)
- [x] Implement 7 tools (`agent/tools.ts`): `searchKb`, `captureLead`, `scheduleAppointment` (Cal.com API + Indonesian/English natural date resolver), `handoffHuman` (ticket + owner notify via Telegram & starter `mail`), `pauseBot`, `snoozeUser`, `catalogQuery`
- [x] Register `serverApi: { prefix: '/api/webhooks' }` in `plugin.ts` and shared `ChannelAdapter` contract (`channels/shared.ts`)
- [x] Implement MVP Channel Adapters (#1, #2, #3):
  - **Telegram** (`channels/telegram.ts`): webhook + secret token + token masking on file URLs + admin connect/test flow adapted from `usecase/mailbox`
  - **WhatsApp Cloud API** (`channels/whatsapp.ts`): GET/POST webhook with HMAC-SHA256 verification + signed media proxy `/api/webhooks/whatsapp/media/:id`
  - **GOWA (`go-whatsapp-web-multidevice`)** (`channels/gowa.ts`): POST webhook with `X-Webhook-Signature-256` (`<timestamp>.<rawBody>`) anti-replay + `X-Webhook-Request-Id` dedupe, ignore `@g.us` groups, map `is_from_me` → owner takeover pause (1h), alert owner on `device.disconnected` / `device.logged_out` / `device.temporary_ban`, send via `POST /send/message` (Basic Auth + optional `X-Device-Id`)
- [x] Channels management page (`/admin/sapabot/channels`): status badges (terhubung / belum dikonfigurasi), webhook URLs with copy button, test connection buttons for Telegram, WA Cloud, GOWA, and Cal.com
- [x] Tests: agent debounce/buffer, anti-spam, reply chunking, all 7 tools, Cal.com date resolver, Telegram/WA Cloud/GOWA webhook parsing, signature verification, GOWA `is_from_me` takeover & device disconnect alert

## Phase 4: Realtime Live Inbox, Leads, Tickets & Overview
- [x] WebSocket live updates (`live.ts`, `fetch` + `webSocket*` + `afterWrite` hooks in `plugin.ts`, adapted from `usecase/feedback`)
- [x] Live Inbox (`/app/inbox`): 2-pane realtime view, filters (`Semua`, `Perlu manusia`, `Dijeda`, per kanal), search, tool-call chips, human reply (sends via channel adapter + auto-pause 1h), 1-click "Kembalikan ke bot" (+ optional context note), AI Co-pilot "Sarankan balasan"
- [x] Niche Packs (`niches.ts`): `umum`, `kuliner`, `klinik`, `properti`, `jasa`
- [x] Leads (`/app/leads`): niche-aware pipeline status, search/filter, CSV export (`GET /api/sapabot/leads/export`)
- [x] Tickets (`/app/tickets`): open/resolved list, resolve action linked to `users` (`ON DELETE SET NULL`), jump to inbox thread
- [x] Overview (`/app`): KPI `StatCard`s, bot health banner (AI status, pause state, budget)
- [x] Tests: inbox reply/pause/resume/suggest, WebSocket live hooks, leads CRUD + formula-safe CSV export, tickets resolve

## Phase 5: Optional Channel Expansion (Meta Official IG & Messenger)
- [ ] **Meta Official** (`channels/meta.ts`): Facebook Messenger & Instagram DM via `/api/webhooks/meta`, dual App Secret check, `IG_OFFICIAL` kill switch
- [ ] Add Meta IG/Messenger card to `/admin/channels`
- [ ] Tests: Meta signature & event parsing (Messenger + Instagram DM)

## Phase 6: Durable Jobs, Insights, Flywheel, Follow-up & Watchdog
- [x] Migration `sapabot_0003_automation`: `sb_jobs`, `sb_conversation_insights`, `sb_customer_facts`, `sb_improvement_suggestions`, `sb_followup_sends`
- [x] Durable Job Runner (`jobs.ts` + `automation/runner.ts` via plugin `alarm` hook, adapted from `usecase/donations` with atomic `transactionSync` alarm, leases, retry backoff)
- [x] **Insights Analyzer** (`automation/insights.ts`): grades idle ≥ 3h conversations (`sentiment`, `resolution`, `bot_score`, `topics`, `summary`, `missed_kb`, `sale_opportunity`, `customer_facts`) + `/app/insights` UI & "Analisis sekarang" button
- [x] **Self-Improvement Flywheel** (`automation/flywheel.ts`): KB gap drafts + owner takeover lesson distillation (deduped by fingerprint), Manual vs Copilot mode + `/app/improvements` UI
- [x] **Automated Follow-up** (`automation/followup.ts`): 3–20h window, hot/active criteria, single-send PK claim, daily cap
- [x] **Watchdog** (`automation/watchdog.ts`): ≥ 3 failures in 30m → owner alert (6h throttle)
- [x] **Auto-Purge**: nightly deletion of `sb_messages` older than 90 days
- [x] Tests: insights grading/parsing, flywheel detect/apply/copilot safety, follow-up eligibility/single-send, watchdog throttle, 90-day purge (`automation.test.ts`)

## Phase 7: Broadcast Campaigns, Visual Agent Canvas, Costs & Production Build
- [x] Migration `sapabot_0004_campaigns`: `sb_tracked_links`, `sb_template_sends`
- [x] Segments & Broadcast Campaigns (`campaigns.ts`): `in_window_24h`, `hot_opportunities`, `telegram_all`, `gowa_recent_7d` (strict rate-limited safe batch for GOWA), daily quota cap, anti-duplicate `UNIQUE(campaign_key, conversation_id)`, tracked link redirect (`/l/:code`), `/app/campaigns` UI
- [x] Visual Agent Pipeline in `/app/agent`: interactive pipeline view (Buffer → Otak & Gaya → Tools Aktif → Balasan) with 1-click tool toggles & global pause switch
- [x] Stats & Costs (`/admin/sapabot/costs`): token usage breakdown per model, editable custom model prices, monthly budget cap form
- [x] End-to-end verification pass: `bun run check`, `bun run test` (67 files / 618 passed), `bun run build`, `bun run init-project --check`

---

## Log
- **2026-12-13**: UI/UX browser review & inline-editing polish via `ego-browser`: inline `FormSheet` drawers on every channel card in `/admin/sapabot/channels` (Telegram, WA Cloud, GOWA, Cal.com, Owner Alerts) and on all 4 clickable pipeline nodes in `/app/agent`, friendly Indonesian tool labels, streamlined sidebar (`nav.hide: ['/app/mcp']`, paired tabs for `Pengetahuan & Katalog` and `Wawasan & Perbaikan`, mobile bottom nav), inline Vectorize toggle in `/app/kb`, accurate 3-step setup checklist & clickable KPI cards in `/app`, widened Leads search input, labeled custom model price columns in `/admin/sapabot/costs`, and helpful empty-state CTAs in `/app/inbox`. Verified in `ego-browser`, `bun run check`, `bun run init-project --check`, `bun run build`, and `bun run test` (67 files / 618 passed).
- **2026-12-13**: Phase 7 built and verified (`bun run check`, `bun run init-project --check`, `bun run build`, `bun run test` 67 files / 618 passed): migration `sapabot_0004_campaigns` (`sb_tracked_links`, `sb_template_sends`), segmented broadcast campaigns with anti-duplicate lock & GOWA rate-limit safety (`campaigns.ts`, `/app/campaigns`, `/l/:code`), interactive Visual Agent Pipeline + tool toggles + global pause in `/app/agent`, token cost report & custom model pricing (`/admin/sapabot/costs`, `costs.ts`), and `campaigns-costs.test.ts`.
- **2026-12-13**: Phase 6 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 66 files / 616 passed): migration `sapabot_0003_automation` (`sb_jobs`, `sb_conversation_insights`, `sb_customer_facts`, `sb_improvement_suggestions`, `sb_followup_sends`), durable job runner via `alarm` (`jobs.ts`, `automation/runner.ts`), Insights Analyzer (`automation/insights.ts`, `/app/insights`), Self-Improvement Flywheel (`automation/flywheel.ts`, Manual vs Copilot, `/app/improvements`), Automated Follow-up (`automation/followup.ts`), Watchdog (`automation/watchdog.ts`), 90-day message auto-purge, customer memory + learned lessons wired into `SapabotAgent`, and `automation.test.ts`.
- **2026-12-13**: Phase 4 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 65 files / 612 passed): WebSocket live fan-out (`live.ts`, `init`/`fetch`/`webSocketMessage`/`afterWrite`, `/api/sapabot/live`, `useLiveInbox.ts`), realtime 2-pane Live Inbox (`/app/inbox` with human reply + 1h pause, 1-click resume + optional context note, AI Co-pilot suggest reply), Niche Packs (`niches.ts`: `umum`, `kuliner`, `klinik`, `properti`, `jasa`), Leads (`/app/leads` + formula-safe CSV export), Tickets (`/app/tickets`), upgraded Overview (`/app`), and `inbox-crm.test.ts`.
- **2026-12-13**: Phase 3 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 64 files / 609 passed): `SapabotAgent` DO (debounce buffer + stranded-alarm rescue + anti-spam + Whisper audio + 6-round tool loop + reply chunker), all 7 tools (`searchKb`, `catalogQuery`, `captureLead`, `scheduleAppointment`/Cal.com + ID/EN natural date resolver, `handoffHuman` + Telegram/SMTP owner notify, `pauseBot`, `snoozeUser`), 3 MVP channel adapters (`telegram`, `whatsapp` + signed media proxy, `gowa` with anti-replay HMAC, request-id dedupe, `is_from_me` takeover, & device disconnect alerts), `serverApi` webhooks, `/admin/sapabot/channels` UI, and `channels-agent.test.ts`.
- **2026-12-13**: Phase 2 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 63 files / 602 passed): migration `sapabot_0002_kb` (`sb_kb_docs`, `sb_kb_chunks`, `sb_kb_chunks_fts`, rowless `sb_chunk_vectors` & `sb_vector_deletes`), Markdown chunking + FTS5 trigram search + optional Workers AI/Vectorize RRF hybrid search (`kb/docs.ts`, `kb/vectors.ts`, `kb/semantic.ts`), SSRF-safe web crawler (`kb/crawl.ts`), `catalog.ts`, API routes (`/api/sapabot/kb/*`, `/api/sapabot/catalog/*`), `/app/kb` & `/app/catalog` UI, and `kb-catalog.test.ts`.
- **2026-12-13**: Phase 1 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 62 files / 597 passed): migration `sapabot_0001_core` (`sb_*` core tables + rowless `sb_rate`), encrypted AI settings (`settings.ts`), native-fetch multi-provider LLM client (Anthropic prompt caching + OpenAI-compatible + xAI + failover + tier auto-selector + budget guard + `pricing.ts`), `POST /api/admin/sapabot/ai/test`, `POST /api/sapabot/playground`, `GET /api/sapabot/status`, and `/app/agent` Playground UI.
- **2026-12-13**: Phase 0 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 61 files / 588 passed). Durable Object classes named `SapabotDb` and `SapabotAgent` (matching `init-project sapabot`).
- **2026-12-13**: Created `usecase/sapabot` branch & worktree from `origin/main` (`f877acd1a`). Completed repository study of `santmun/forja` and reuse audit of sibling `usecase/*` branches. Scoped MVP channels to Telegram, WhatsApp Cloud API, and GOWA (`go-whatsapp-web-multidevice`), with Meta IG/Messenger in Phase 5 (dropped Twilio/ManyChat/Learn Mode). Wrote `AGENTS.project.md`, `docs/sapabot/SPEC.md`, `docs/sapabot/PLAN.md`, and `docs/sapabot/HANDOFF.md`.
