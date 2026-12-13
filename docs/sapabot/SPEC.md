# SapaBot — Specification

Self-hosted, open-source AI customer support & sales chatbot for Indonesian SMBs on Cloudflare Workers, built as a plugin on `websiap-starterkit`. Inspired by [Forja](https://github.com/santmun/forja) (MIT).

## 1. Goals & Non-Goals

### Goals
- **Multichannel AI inbox**: receive and reply to customer messages from **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)** in MVP—with **Meta Official (Instagram DM & Facebook Messenger)** as an optional phase—through one unified brain and realtime staff inbox.
- **Zero-SaaS-lock-in on Cloudflare**: runs on the owner's Cloudflare account using their own LLM API key, with encrypted settings, built-in auth, and SQLite backup/restore from `websiap-starterkit`.
- **Works on Free plan & local dev**: SQLite FTS5 powers Knowledge Base retrieval out of the box; Cloudflare Workers AI (embeddings + Whisper audio transcription) and Vectorize are optional runtime upgrades.
- **Human-in-the-loop by design**: 1-click inbox takeover, AI Co-pilot reply suggestions, explicit handoff tickets with multi-channel owner alerts, and reviewable self-improvement suggestions (Manual or Copilot mode).
- **Zero core edits**: everything lives in `src/features/sapabot/`, `src/project/`, and `SHARED_FILES` so `bun run sync-main` stays conflict-free.

### Non-Goals
- Multi-tenant SaaS billing or hosted control plane (one deploy = one business; an optional Bearer-protected `/api/control/*` metrics endpoint is provided for agency/fleet monitoring).
- Storing raw customer audio/images permanently (transcribe/describe only).
- Hardcoded business catalogs or `member/config.local.ts` files (everything is managed in the admin UI).

---

## 2. Reuse Map (Starterkit & Sibling Branches)

Follow `AGENTS.md`: import from `main`; copy patterns and tests from sibling `usecase/*` branches (never import across branches).

| Area | Source | What to Reuse |
|---|---|---|
| Auth, roles, sessions, Google login | `main` (`src/features/auth`) | Full multi-user `admin` / `member` auth (replaces Forja's HTTP Basic Auth). |
| Encrypted secrets & settings UI | `main` (`src/features/settings`) | `defineSettings` with `type: 'secret'` encrypted via `SETTINGS_KEY` (replaces plaintext D1 settings & manual `wrangler secret` for provider/channel keys). |
| Outgoing SMTP email + outbox | `main` (`src/features/mail`) | Handoff email notifications to owner (with optional Resend fallback if needed). |
| Backup & restore + WriteLock | `main` (`src/features/backup`, `src/server/lock.ts`) | Automatic SQLite backup; `rowlessTables` for derived vector tracking. |
| Unified SPA UI | `main` (`src/ui/*`) | `areas: 'combined'`, `DataTable`, `DetailDrawer`, `FormSheet`, `StatCard`, `PageHeader`, `ConfirmDialog`, `CommandPalette`, dark mode. |
| Per-conversation Agent DO + LLM client + Hybrid RAG + Realtime Inbox + AI Cost/Playground | `origin/usecase/feedback` | `FeedbackAgent` DO pattern, lightweight `agent/client.ts` (streaming + tool calling, no heavy SDK), `vectors.ts` + `semantic.ts` + `search.ts` (FTS5 + optional Vectorize + `setVectorStoreDouble`), `crawl.ts` (web-to-KB), `admin/AiPage.tsx` + `AiPlayground.tsx` + `usage.ts` + `prices.ts`, `app/Inbox.tsx` + WebSocket `live.ts`. |
| AI settings schema + image/R2 pattern | `origin/usecase/ai-agent-meal-helper` | `src/features/ai/settings.ts` conventions for OpenAI-compatible/BYO-LLM settings. |
| Telegram bot setup & owner alerts | `origin/usecase/mailbox` (`mailbox-telegram`), `origin/usecase/server-manager` (`alerts`) | Admin Telegram connection flow, chat verification, test message, and owner alert sender. |
| Durable background jobs via `alarm` | `origin/usecase/donations` (`jobs.ts`, `alarm-proof.test.ts`) | SQLite job queue (`sb_jobs`) with atomic `transactionSync` alarm scheduling, leases, retry backoff, and dispatch fence—handles Insights, Flywheel, Follow-up, Watchdog, 90-day Purge, and Campaigns without needing a Worker `scheduled()` hook on `main`. |
| External webhook `serverApi` | `origin/usecase/qris-bridge`, `origin/usecase/event` | `serverApi: { prefix: '/api/webhooks' }` for signature-verified inbound webhooks. |
| CSV export | `origin/usecase/event`, `origin/usecase/ruangtim` | Safe `text/csv` streaming/download for Leads export. |

---

## 3. Architecture Overview

```mermaid
flowchart LR
    Cust["Customer (Telegram / WA Cloud / GOWA / IG & Messenger)"] -->|webhook| W["Worker (/api/webhooks/*)"]
    W -->|verify sig & route| DO["SapaBotAgent DO (1 per channel:user)"]
    DO -->|buffer 15s + alarm| LLM["LLM Provider (Anthropic / OpenAI / xAI / OpenAI-compat)"]
    DO <-->|RPC| DB[("SapaBotDb DO (SQLite + FTS5 + sb_jobs + WS)")]
    DO -.->|optional| VEC[("Workers AI + Vectorize")]
    DB -->|afterWrite WS| UI["/app & /admin React SPA (Live Inbox, KB, Leads, Tickets, Insights)"]
    DB -->|alarm jobs| JOBS["Insights · Flywheel · Follow-up · Watchdog · Purge · Campaigns"]
    DO -->|chunked reply| Cust
    DO -.->|handoff / watchdog| OWN["Owner Alert (Telegram / Email)"]
```

### Key Architectural Decisions
1. **Two Durable Objects** (exported in `src/durable-objects.ts`):
   - `SapaBotDb` (`Db` alias): single source of truth for all relational data, FTS5 search, WebSocket connections for the Live Inbox, and the durable job scheduler (`sb_jobs` + `alarm`).
   - `SapaBotAgent`: one DO per `channel:channelUserId` (`idFromName(...)`). Holds only ephemeral per-user buffer state (`pendingMessages`, debounce alarm, turn counters). Calls `database(env).sapabot*()` for persistence and config.
2. **LLM Layer**:
   - Supports **Anthropic** (with ephemeral system-prompt caching), **OpenAI / OpenAI-compatible** (including custom `baseUrl` & Cloudflare AI Gateway), and **xAI (Grok)**.
   - Two tiers (`fast` and `smart`) with automatic escalation (high tool count, image retry, low KB match score, customer frustration keywords in Indonesian/English) and cross-provider failover with jittered retry.
   - **Budget Guard**: monthly USD cap tracked from token usage (`sb_messages` + `sb_ai_prices`). Exceeding the cap downgrades to `fast` tier—the bot never goes silent over budget.
3. **Hybrid Knowledge Base**:
   - Documents (`sb_kb_docs`) are chunked into `sb_kb_chunks` and indexed into `sb_kb_chunks_fts` in the same write transaction.
   - Optional web crawler (`sb_kb_sources`) imports pages from the business website into the KB.
   - When `AI` and `VECTORS` bindings are present and enabled in settings, a `vector_sync` job embeds chunks into Vectorize and `searchKb` fuses FTS5 + semantic rankings (`fuseRanked`).
4. **Durable Job Queue (`sb_jobs`)**:
   - Replaces Forja's `scheduled()` cron with self-rescheduling recurring jobs (`followup_sweep` every 30m, `watchdog_check` every 15m, `nightly_maintenance` daily at 03:00 WIB/UTC: purge >90d messages → insights analyzer → flywheel detector → copilot auto-apply) plus on-demand jobs (`vector_sync`, `web_crawl`, `campaign_send`).

---

## 4. Database Schema (`sb_*`)

All tables live in `SapaBotDb` via `sapabot_NNNN_*` migrations:

- **Core messaging**:
  - `sb_conversations` (`id`, `channel`, `channel_user_id`, `display_name`, `started_at`, `last_message_at`, `paused_until`, `open_ticket_id`, `metadata_json`, `UNIQUE(channel, channel_user_id)`)
  - `sb_messages` (`id`, `conversation_id`, `role` `'user'|'assistant'|'owner'|'tool'`, `content`, `tool_calls_json`, `model_used`, `input_tokens`, `output_tokens`, `cached_input_tokens`, `audio_seconds`, `image_count`, `cost_usd`, `created_at`)
- **CRM & Support**:
  - `sb_leads` (`id`, `conversation_id`, `name`, `contact`, `channel_user_id`, `intent`, `notes`, `status` `'new'|'contacted'|'sold'|'lost'`, `metadata_json`, `created_at`, `updated_at`)
  - `sb_tickets` (`id`, `conversation_id`, `category` `'billing'|'product'|'complaint'|'other'`, `summary`, `transcript`, `status` `'open'|'resolved'`, `resolved_at`, `resolved_by_user_id` FK `users ON DELETE SET NULL`, `created_at`)
  - `sb_catalog` (`id`, `sku`, `name`, `description`, `price`, `currency`, `active`, `metadata_json`, `updated_at`) — replaces Forja's static `config.local.ts` catalog.
- **Knowledge Base**:
  - `sb_kb_docs` (`id`, `title`, `content`, `source_type` `'manual'|'web'|'flywheel'`, `source_url`, `updated_at`)
  - `sb_kb_chunks` (`id`, `doc_id`, `heading`, `content`, `ord`) + `sb_kb_chunks_fts` (FTS5)
  - `sb_chunk_vectors`, `sb_vector_deletes` (rowless — Vectorize sync state)
- **AI Intelligence & Self-Improvement**:
  - `sb_conversation_insights` (`conversation_id` PK, `analyzed_at`, `sentiment`, `resolution`, `bot_score`, `topics_json`, `summary`, `missed_kb`, `sale_opportunity`)
  - `sb_customer_facts` (`conversation_id`, `fact`, `learned_at`, `PRIMARY KEY(conversation_id, fact)`)
  - `sb_improvement_suggestions` (`id`, `kind` `'kb_entry'|'leccion'`, `fingerprint`, `title`, `payload_json`, `evidence`, `status` `'proposed'|'applied'|'dismissed'`, `created_at`, `applied_at`, `UNIQUE(kind, fingerprint)`)
  - `sb_followup_sends` (`conversation_id` PK, `reason` `'hot'|'active'`, `sent_at`)
- **Campaigns & Segmentation**:
  - `sb_tracked_links` (`code` PK, `conversation_id`, `target`, `target_url`, `clicks`, `last_click_at`, `created_at`)
  - `sb_keyword_hits` (`id`, `keyword`, `conversation_id`, `phase`, `created_at`)
  - `sb_conv_labels` (`conversation_id` PK, `variant`, `interest`, `objection`, `summary`, `labeled_at`)
  - `sb_template_sends` (`id`, `campaign_key`, `conversation_id`, `kind` `'freeform'|'template'`, `template_sid`, `sent_at`, `UNIQUE(campaign_key, conversation_id)`)
- **Operations**:
  - `sb_jobs` (`id`, `kind`, `entity`, `payload_json`, `state`, `run_at`, `lease_until`, `attempts`, `max_attempts`, `last_error`, `created_at`, `updated_at`)
  - `sb_ai_prices` (`model_id` PK, `input_per_1m`, `cached_per_1m`, `output_per_1m`, `updated_at`)
  - `sb_rate` (rowless — anti-spam / webhook rate limits & webhook request-id deduplication)

---

## 5. Channels, Tools & Automation Behavior

### Inbound Channels (`/api/webhooks/*`)
All channels implement a shared `ChannelAdapter` contract (`parseIncoming`, `sendReply`, `window24h`), so adding more channels later requires only a new adapter and webhook route.

**MVP Channels (Phase 3):**
- `POST /api/webhooks/telegram`: Telegram Bot webhook with `X-Telegram-Bot-Api-Secret-Token` check + token masking on file URLs.
- `GET/POST /api/webhooks/whatsapp`: WhatsApp Cloud API (Meta) verification + HMAC-SHA256 signature check + `GET /api/webhooks/whatsapp/media/:id` signed media proxy.
- `POST /api/webhooks/gowa`: GOWA (`go-whatsapp-web-multidevice`) webhook with `X-Webhook-Signature-256` (`<timestamp>.<rawBody>` HMAC-SHA256 + anti-replay window) and `X-Webhook-Request-Id` deduplication; ignores group JIDs (`@g.us`) by default; maps `payload.is_from_me = true` to `isOwnerMessage` (auto-pauses bot for 1h when owner replies from phone/WA Web); triggers owner alert on `device.disconnected`, `device.logged_out`, or `device.temporary_ban`. Replies sent via `POST <gowa_base_url>/send/message` with Basic Auth + optional `X-Device-Id`.

**Optional Expansion (Phase 5):**
- `GET/POST /api/webhooks/meta`: Meta Official (Facebook Messenger & Instagram DM) verification + dual App Secret check + `IG_OFFICIAL` kill switch.

*(Deferred/out of initial scope: Twilio WhatsApp, ManyChat, Universal Webhook Learn Mode.)*

### Agent Pipeline (`SapaBotAgent`)
1. **Owner intervention check**: if `isOwnerMessage`, pause conversation for 1 hour and stop.
2. **Pause & Anti-Spam check**: ignore if conversation paused; 3 identical messages in last 5 → 1h cooldown; daily turn cap → polite Indonesian farewell + 12h cooldown.
3. **Media preprocessing**:
   - Audio → Workers AI Whisper transcription (`@cf/openai/whisper-large-v3-turbo`) when `AI` binding is available; graceful fallback note otherwise.
   - Image → attach as multimodal input when enabled (masking Telegram token in DB storage).
4. **Buffer & Debounce**: append to `pendingMessages`, arm alarm for `bufferSeconds` (default 15s, configurable 1–60s). If oldest buffered message is > 2x `bufferSeconds` (stranded alarm rescue), process in 500ms.
5. **Turn execution**:
   - Load last 20 messages + up to 8 `sb_customer_facts` + enabled tools + active learned lessons (max 15).
   - Select tier (`fast` vs `smart`), apply Budget Guard, run up to 6 tool rounds, retry + failover on transient/provider errors.
   - Persist assistant reply, token usage, model used, cost, and tool call trace.
   - Split reply with `chunkReply(text, maxChunks)` (1–5 chunks) and deliver via channel adapter with `interChunkDelayMs`.

### 7 Built-in Tools (individually toggleable in UI)
1. `searchKb` — hybrid FTS5 + optional Vectorize search over `sb_kb_docs`.
2. `captureLead` — create/update lead in `sb_leads` (supports niche `metadata_json`).
3. `scheduleAppointment` — check Cal.com availability & create booking (with Indonesian/English natural date resolver server-side).
4. `handoffHuman` — create ticket in `sb_tickets`, link `open_ticket_id`, notify owner via Telegram and/or SMTP Email (`mail` plugin).
5. `pauseBot` — pause bot for current conversation.
6. `snoozeUser` — snooze conversation for a requested duration.
7. `catalogQuery` — search `sb_catalog` by name, description, or SKU (top 5 matches with price).

### Automated Loops (via `sb_jobs`)
- **Insights Analyzer**: grades idle conversations (≥ 3h since last message, ≥ 2 messages) with `fast` model → writes `sb_conversation_insights` & `sb_customer_facts`.
- **Self-Improvement Flywheel**:
  - `missed_kb` → drafts `kb_entry` suggestion.
  - Owner takeover threads → distills concise imperative rule (`leccion`, ≤ 140 chars).
  - Deduped by `(kind, fingerprint)` so dismissed ideas never recur.
  - **Manual** (owner clicks Terapkan/Abaikan) or **Copilot** (auto-applies safe suggestions nightly).
- **Automated Follow-up**: 1 gentle follow-up per conversation ever (`sb_followup_sends` PK claim) for idle 3–20h threads where bot spoke last and `sale_opportunity = 1` or user sent ≥ 4 messages. Respects global pause & daily cap (default 30/day).
- **Watchdog**: if ≥ 3 failed assistant replies in 30 minutes, alerts owner (6h throttle).
- **Auto-Purge**: deletes `sb_messages` older than 90 days nightly.

---

## 6. UI & Navigation (`areas: 'combined'`, Indonesian)

All pages live under `/app` and `/admin` in one unified sidebar (`areas: 'combined'`):

- **Operasional**:
  - `Ringkasan` (`/app`): KPI cards (`StatCard`), bot health banner (handoff alert channel status, active channels, pending insights/improvements).
  - `Kotak Masuk` (`/app/inbox`): realtime WebSocket 2-pane inbox, filter (`Semua`, `Perlu manusia`, `Dijeda`, per kanal), search, human reply (auto-pause 1h), 1-click "Kembalikan ke bot" (+ optional context note), AI Co-pilot "Sarankan balasan", tool-call chips.
  - `Prospek` (`/app/leads`): `DataTable` with status pipeline (customizable via Niche Pack), detail drawer, CSV export.
  - `Tiket` (`/app/tickets`): open/resolved escalation tickets linked to inbox threads.
- **Pengetahuan & Produk**:
  - `Basis Pengetahuan` (`/app/kb`): CRUD documents, web crawler import, chunk count & semantic index status, global reindex.
  - `Katalog` (`/app/catalog`): CRUD products/services & prices used by `catalogQuery`.
- **Agen & Otomasi**:
  - `Agen Saya` (`/app/agent`): interactive visual pipeline view (Buffer → Otak & Prompt → Model → Tools → Balasan) + Playground ("Uji bot") + tool toggles & global pause switch.
  - `Wawasan` (`/app/insights`): sentiment/resolution breakdown, bot score, missed KB questions, sales opportunities, "Analisis sekarang" button.
  - `Perbaikan` (`/app/improvements`): Flywheel queue (Terapkan / Abaikan), active learned lessons list, Manual vs Copilot toggle.
  - `Kampanye` (`/app/campaigns`): segment preview, free-form (in-window / Telegram / rate-limited GOWA) + Meta WA Cloud template (out-of-window) sender, daily quota indicator, send log.
- **Pengelolaan (Admin)**:
  - `Koneksi Kanal` (`/admin/channels`): setup & status cards for Telegram, WhatsApp Cloud API, GOWA, Cal.com, and (Phase 5) Meta IG/Messenger.
  - `Statistik & Biaya` (`/admin/costs`): token usage, model pricing table, monthly USD budget cap.
  - `Pengaturan` (`/admin/settings`): starter settings extended with SapaBot sections (Identitas & Niche, Penyedia AI & BYO-LLM, Kredensial Kanal, Notifikasi Handoff, Pencarian Semantik).
  - `Pengguna`, `Backup`, `Tampilan` (from starter).

### Optional Control-Plane API (`/api/control/*`)
- Guarded by `CONTROL_PLANE_TOKEN` (Bearer, fail-closed): `GET /api/control/health` and `GET /api/control/metrics?range=7d|30d|all`.

### Niche Packs (`src/features/sapabot/niches/`)
- Configurable via settings (`sapabot.niche`): `umum` (default), plus starter Indonesian SMB packs (`kuliner`, `klinik`, `properti`, `jasa`) that customize lead labels, pipeline statuses, extra metadata columns, playbook prompt, and default tone without forking code.
