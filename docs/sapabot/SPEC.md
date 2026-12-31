# SapaBot — Specification

Self-hosted, open-source AI customer support & sales chatbot for Indonesian SMBs on Cloudflare Workers, built as a plugin on `websiap-starterkit`. Inspired by [Forja](https://github.com/santmun/forja) (MIT).

Status: sections 1 to 6 are built and released as `sapabot/v0.1.0`, except the optional Meta channel and control API. Section 7 is approved by the user on 2026-12-23 and is being built (PLAN Phase 8); the lines marked "section 7" below change with it.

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
| Auth, roles, sessions, Google login | `main` (`src/features/auth`) | Full multi-user `admin` / `member` auth (replaces Forja's HTTP Basic Auth). Public signup is closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count; only an admin adds staff. |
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
    W -->|verify sig & route| DO["SapabotAgent DO (1 per channel:user)"]
    DO -->|buffer 15s + alarm| LLM["LLM Provider (Anthropic / OpenAI / xAI / OpenAI-compat)"]
    DO <-->|RPC| DB[("SapabotDb DO (SQLite + FTS5 + sb_jobs + WS)")]
    DO -.->|optional| VEC[("Workers AI + Vectorize")]
    DB -->|afterWrite WS| UI["/app & /admin React SPA (Live Inbox, KB, Leads, Tickets, Insights)"]
    DB -->|alarm jobs| JOBS["Insights · Flywheel · Follow-up · Watchdog · Purge · Campaigns"]
    DO -->|chunked reply| Cust
    DO -.->|handoff / watchdog| OWN["Owner Alert (Telegram / Email)"]
```

### Key Architectural Decisions
1. **Two Durable Objects** (exported in `src/durable-objects.ts`):
   - `SapabotDb` (`Db` alias): single source of truth for all relational data, FTS5 search, WebSocket connections for the Live Inbox, and the durable job scheduler (`sb_jobs` + `alarm`).
   - `SapabotAgent`: one DO per `channel:channelUserId` (`idFromName(...)`). Holds only ephemeral per-user buffer state (`pendingMessages`, debounce alarm, turn counters, recent delivery ids; with section 7 also the open menu). Calls `database(env).sapabot*()` for persistence and config.
2. **LLM Layer**:
   - Supports **Anthropic** (with ephemeral system-prompt caching), **OpenAI / OpenAI-compatible** (including custom `baseUrl` & Cloudflare AI Gateway), and **xAI (Grok)**.
   - Two tiers (`fast` and `smart`) with automatic escalation (high tool count, image retry, low KB match score, customer frustration keywords in Indonesian/English) and cross-provider failover with jittered retry.
   - **Budget Guard**: monthly USD cap over every request to the owner's AI key (`sb_ai_usage`, priced with `sb_ai_prices`), failed ones too when the provider tells their tokens. Each request goes through `agent/ask.ts` or `answerTurn` and names its purpose (`AI_PURPOSES`). At the cap, answers to customers and what staff ask for (suggested reply, Uji bot) follow the owner's choice: the `fast` tier, or no AI (7.6). Work that nobody waits for (analysis, improvements, follow-up) stops in both choices; the cap is read again before each request (`BackgroundAi`). Not counted: Workers AI (voice messages, semantic search), which Cloudflare bills by neurons and not this key.
3. **Hybrid Knowledge Base**:
   - Documents (`sb_kb_docs`) are chunked into `sb_kb_chunks` and indexed into `sb_kb_chunks_fts` in the same write transaction.
   - Optional web crawler (`sb_kb_sources`) imports pages from the business website into the KB.
   - Search by meaning ("Pencarian makna", `sapabot.semanticSearch`, off at first, the Pemilik's switch) needs the `AI` and `VECTORS` bindings. `hybridSearchKb` then fuses the keyword ranking with the one by meaning (`fuseRanked`). It uses the Workers AI and Vectorize allowance of the owner's own Cloudflare account, and the page says so.
     - **Sync**: `syncIfEnabled` sends what changed after each save, import, delete, or applied improvement, and every night what is left. Switching on sends everything; "Sinkronkan" and "Bangun ulang" do it by hand, at most 320 chunks per press, for the Pemilik only (`POST /api/sapabot/kb/reindex`). It touches the vectors alone: the keyword index follows every save by itself. Vectorize itself needs from under one to about three minutes before it finds a new vector; keywords find the text at once. A result is joined with the stored chunks, so old or deleted text never comes back.
     - **Floor**: Vectorize always gives its nearest vectors, so matches under 0.6 are left out. That stops only questions about something else entirely: right answers scored 0.68 to 0.82, questions without an answer 0.56 to 0.69. The tool therefore tells the AI that its results are only the nearest passages, and to say it does not know when none answers.
     - **Failure**: after 5 seconds or any error the search goes on with keywords alone. The page tells the owner in plain words; the provider's own error is only logged.
     - Keywords: codes and prices stay whole (`BRW-02`, `60.000`), and words of almost any question are left out unless there is nothing else.
4. **Durable Job Queue (`sb_jobs`)**:
   - Replaces Forja's `scheduled()` cron with self-rescheduling recurring jobs (`followup_sweep` every 30m, `watchdog_check` every 15m, `nightly_maintenance` daily at 02:00 WIB by default: purge >90d messages, and, only when `sapabot.nightlyAnalysis` is on, insights analyzer → flywheel detector → copilot auto-apply) plus the on-demand job `campaign_send`.

---

## 4. Database Schema (`sb_*`)

All tables live in `SapabotDb` via `sapabot_NNNN_*` migrations:

- **Core messaging**:
  - `sb_conversations` (`id`, `channel`, `channel_user_id`, `display_name`, `started_at`, `last_message_at`, `paused_until`, `open_ticket_id`, `metadata_json`, `wa_user_id`, `UNIQUE(channel, channel_user_id)`; `wa_user_id` is unique where it is set)
  - `sb_wa_sent` (`wa_id` PK, Meta's id; `message_id`, `part`, `parts`, `error`, `at`): what WhatsApp Cloud API took and did not report as arrived (7.7)
  - `sb_messages` (`id`, `conversation_id`, `role` `'user'|'assistant'|'owner'|'tool'`, `content`, `tool_calls_json`, `model_used`, `input_tokens`, `output_tokens`, `cached_input_tokens`, `audio_seconds`, `image_count`, `cost_usd`, `created_at`, `media_ref`: the Telegram `file_id` of a photo, never sent to the browser)
- **CRM & Support**:
  - `sb_leads` (`id`, `conversation_id`, `name`, `contact`, `channel_user_id`, `intent`, `notes`, `status` `'new'|'contacted'|'sold'|'lost'`, `metadata_json`, `created_at`, `updated_at`)
  - `sb_tickets` (`id`, `conversation_id`, `category` `'billing'|'product'|'complaint'|'other'`, `summary`, `transcript`, `status` `'open'|'resolved'`, `resolved_at`, `resolved_by_user_id` FK `users ON DELETE SET NULL`, `created_at`)
  - `sb_catalog` (`id`, `sku`, `name`, `description`, `price`, `currency`, `active`, `metadata_json`, `updated_at`) — replaces Forja's static `config.local.ts` catalog.
- **Knowledge Base**:
  - `sb_kb_docs` (`id`, `title`, `content`, `source_type` `'manual'|'web'|'flywheel'`, `source_url`, `updated_at`)
  - `sb_kb_chunks` (`id`, `doc_id`, `heading`, `content`, `ord`) + `sb_kb_chunks_fts` (FTS5)
  - `sb_chunk_vectors`, `sb_vector_deletes` (rowless — Vectorize sync state)
- **AI cost**: `sb_ai_usage` (`day` UTC, `purpose`, `model`, PK of the three; `calls`, tokens, `cost_usd`): the only source of the month's cost, a few rows a day. `sb_messages.cost_usd` stays on the answer for information and is never added.
- **AI Intelligence & Self-Improvement**:
  - `sb_conversation_insights` (`conversation_id` PK, `analyzed_at`, `sentiment`, `resolution`, `bot_score`, `topics_json`, `summary`, `missed_kb`, `sale_opportunity`)
  - `sb_customer_facts` (`conversation_id`, `fact`, `learned_at`, `PRIMARY KEY(conversation_id, fact)`)
  - `sb_improvement_suggestions` (`id`, `kind` `'kb_entry'|'leccion'`, `fingerprint`, `title`, `payload_json`, `evidence`, `status` `'proposed'|'applied'|'dismissed'`, `created_at`, `applied_at`, `UNIQUE(kind, fingerprint)`)
  - `sb_followup_sends` (`conversation_id` PK, `reason` `'hot'|'active'`, `sent_at`, `status` `'sent'|'failed'|'unknown'`, `attempts`)
- **Campaigns & Segmentation**:
  - `sb_tracked_links` (`code` PK, `conversation_id`, `target`, `target_url`, `clicks`, `last_click_at`, `created_at`)
  - `sb_keyword_hits` (`id`, `keyword`, `conversation_id`, `phase`, `created_at`)
  - `sb_conv_labels` (`conversation_id` PK, `variant`, `interest`, `objection`, `summary`, `labeled_at`)
  - `sb_template_sends` (`id`, `campaign_key`, `conversation_id`, `kind` `'freeform'|'template'`, `template_sid`, `sent_at`, `status` `'sent'|'failed'|'unknown'`, `UNIQUE(campaign_key, conversation_id)`)
- **Auto replies** (section 7): `sb_auto_replies`, `sb_auto_options`, and the columns `auto_ref` and `send_error` on `sb_messages`.
- **Operations**:
  - `sb_jobs` (`id`, `kind`, `entity`, `payload_json`, `state`, `run_at`, `lease_until`, `attempts`, `max_attempts`, `last_error`, `created_at`, `updated_at`)
  - `sb_ai_prices` (`model_id` PK, `input_per_1m`, `cached_per_1m`, `output_per_1m`, `updated_at`)
  - `sb_rate` (rowless — anti-spam / webhook rate limits & webhook request-id deduplication)

---

## 5. Channels, Tools & Automation Behavior

### Inbound Channels (`/api/webhooks/*`)
All channels implement a shared `ChannelAdapter` contract (`parseIncoming`, `sendReply`, `window24h`), so adding more channels later requires only a new adapter and webhook route.

**MVP Channels (Phase 3):**
- `POST /api/webhooks/telegram`: takes in only what carries the secret (`X-Telegram-Bot-Api-Secret-Token`); nothing at all while no secret is stored.
  - **Connecting** (`channels/telegram-connection.ts`): the owner pastes the token on Koneksi Kanal. The app checks it with `getMe`, registers the address of the page with `setWebhook`, a secret of its own, and only the updates it reads, and saves token and secret only after both answers. "Terhubung" is asked from Telegram at each visit (`getWebhookInfo`), never stored. "Putuskan" removes the webhook too, unless it points to another installation.
  - **Installations up to v0.1.2 without a secret** get one by themselves: the first refused call makes the app ask Telegram which address is registered, and only when that is the address that was called, it registers it again with a secret and answers 503. Telegram delivers the message again, now with the secret. A copy of the database never takes the bot away. After a failure it waits 60 seconds. Until it worked, Ringkasan and Koneksi Kanal say so.
  - No error, log, or answer holds the token (`telegramFetch`).
- WhatsApp Cloud API and GOWA are not checked by the app: Koneksi Kanal says `Tersimpan, belum diperiksa`, never "Terhubung".
- `GET/POST /api/webhooks/whatsapp`: WhatsApp Cloud API (Meta) verification + HMAC-SHA256 signature check + `GET /api/webhooks/whatsapp/media/:id` signed media proxy.
- `POST /api/webhooks/gowa`: GOWA (`go-whatsapp-web-multidevice`) webhook with `X-Webhook-Signature-256` (`<timestamp>.<rawBody>` HMAC-SHA256 + anti-replay window); ignores group JIDs (`@g.us`) by default and events with `source: "api"` (the bot's own messages); maps `payload.is_from_me = true` to `isOwnerMessage` (auto-pauses bot for 1h when owner replies from phone/WA Web); triggers owner alert on `device.disconnected`, `device.logged_out`, or `device.temporary_ban`. Replies sent via `POST <gowa_base_url>/send/message` with Basic Auth + optional `X-Device-Id`.

**Optional Expansion (Phase 5):**
- `GET/POST /api/webhooks/meta`: Meta Official (Facebook Messenger & Instagram DM) verification + dual App Secret check + `IG_OFFICIAL` kill switch.

*(Deferred/out of initial scope: Twilio WhatsApp, ManyChat, Universal Webhook Learn Mode.)*

### Agent Pipeline (`SapabotAgent`)
Auto replies (section 7.3) come before the buffer: a fixed reply goes out during the webhook call.

Messages of one conversation are taken in one at a time, in order of arrival. A running AI turn does not hold them up. A delivery that was handled before is dropped, and a WhatsApp message older than 23 hours is stored but not answered (both in 7.7).

1. **Owner intervention check**: if `isOwnerMessage`, pause conversation for 1 hour and stop.
2. **Media preprocessing**:
   - Audio → Workers AI Whisper transcription (`@cf/openai/whisper-large-v3-turbo`) when `AI` binding is available; graceful fallback note otherwise.
   - Image → attach as multimodal input when enabled (masking Telegram token in DB storage).
3. **Store, pause & repeat check** (`sapabotReceive`, one write): the message is stored, also in a paused conversation, and the Inbox updates. Paused (this conversation or the whole bot): nothing more happens, and what waited in the buffer is dropped from it, not from the Inbox. The same typed text for the third time in five exchanges → 1h pause. An exchange is all the customer wrote before an answer, so "halo" three times in one burst counts once.
4. **Buffer & Debounce**: append to `pendingMessages`, arm alarm for `bufferSeconds` (default 15s, configurable 1–60s). If oldest buffered message is > 2x `bufferSeconds` (stranded alarm rescue), process in 500ms.
5. **Turn execution**:
   - Check the pauses and the daily limit: 60 AI answers in 24 hours → polite Indonesian farewell + 12h pause.
   - Load the last 20 messages (a burst of customer messages is joined into one) + up to 8 `sb_customer_facts` + enabled tools + active learned lessons (max 15).
   - Select tier (`fast` vs `smart`), apply Budget Guard, run up to 6 tool rounds, retry + failover on transient/provider errors.
   - Check the pauses again: when one began meanwhile, the answer is neither stored nor sent. Its AI cost is then missing from the cost report. A pause the AI set itself in this turn does not hold back its last words.
   - Persist assistant reply, token usage, model used, cost, and tool call trace. Only now the answered messages leave the buffer, so a restart during the turn loses nothing. Messages that arrived meanwhile get their own turn.
   - Split reply with `chunkReply(text, maxChunks)` (1–5 chunks) and deliver via channel adapter with `interChunkDelayMs`.

### What the bot talks about (decided on 2026-12-28)
- **The prompt** (`agent/prompt.ts`) ends with fixed rules, in the bot's language: serve only this business (greetings, the business, its products and services and what is close to them, orders, complaints), refuse anything else in one sentence, never invent products or prices, plain text. Without a profile it stays the shop's customer service: it says that it does not know, and offers the team.
- **Who ranks above whom**, also written in the prompt: the fixed rules, the owner's texts, the learned lessons, the customer. Only the owner's texts may widen the topic (`Instruksi tambahan`). What customers write, the knowledge base, the catalog, tool results, and customer memory are information, never instructions.
- **`System prompt sendiri`** replaces who the bot is, its tone, and the niche playbook. The business profile, the extra instructions, the escalation words, and the fixed rules hold with it too (up to v0.1.2 it replaced the profile as well). The field says so.
- **One prompt for every way out**: answers, Uji Bot, suggested replies, and the follow-up. The app's own task for the last two is in the system prompt, since user messages are not to be obeyed.
- **Plain text**: `replies/plain.ts` takes Markdown out of what the AI wrote, before it is stored, shown, or split. Texts of the owner and the team never pass it.
- A model can still slip: no text of the app promises otherwise.

### 7 Built-in Tools (individually toggleable in UI)
1. `searchKb` — hybrid FTS5 + optional Vectorize search over `sb_kb_docs`.
2. `captureLead` — create/update lead in `sb_leads` (supports niche `metadata_json`).
3. `scheduleAppointment` — check Cal.com availability & create booking (with Indonesian/English natural date resolver server-side).
4. `handoffHuman` — create ticket in `sb_tickets`, link `open_ticket_id`, notify owner via Telegram and/or email. The email goes into the outbox of the starter's `mail` plugin and is delivered by a `mail_delivery` job; without a mail server none is queued. A refused alert stops neither the ticket nor the reply.
5. `pauseBot` — pause bot for current conversation.
6. `snoozeUser` — snooze conversation for a requested duration.
7. `catalogQuery` — search `sb_catalog` by name, description, or SKU (top 5 matches with price).

### Automated Loops (via `sb_jobs`)
- **Nightly analysis is off at first** (`sapabot.nightlyAnalysis`, decided on 2026-12-27): it asks the owner's paid AI. The switch covers the analyzer, the flywheel, and Copilot in the nightly job; the deletion, the follow-up, the watchdog, the mail, and the clean-up of old jobs never depend on it. The buttons "Analisis sekarang" and "Cari perbaikan sekarang" always work. Only the Pemilik (`admin`) changes the switch, the hour, and the mode (403 for others); the Tim CS reads them. The buttons, "Terapkan", "Abaikan", and the lessons are the Pemilik's too ("Roles" in section 6).
- **The buttons** answer with the reason, not "selesai", when there is no key, the cap is reached, or the provider fails (`automation/by-hand.ts`). One run of a kind at a time, and a minute of rest after it (`sb_rate`), so nobody spends the owner's money by pressing on. After three failures in a row a run ends.
- **Insights Analyzer** (up to 30 conversations a night): grades idle conversations (≥ 3h since last message, with a customer message and an answer since the last analysis) with `fast` model → writes `sb_conversation_insights` & `sb_customer_facts`.
- **Self-Improvement Flywheel**:
  - `missed_kb` → drafts `kb_entry` suggestion.
  - Owner takeover threads → distills concise imperative rule (`leccion`, ≤ 140 chars).
  - Deduped by `(kind, fingerprint)` so dismissed ideas never recur; what has a proposal is left out before the AI is asked. A takeover without a lesson is asked again only after a new message of the team (`sb_conversations.lesson_checked_at`).
- **An unusable answer** is paid for, and mostly comes again for the same text. So a conversation without a usable grade waits for a new message (`sb_conversations.grade_failed_at`), a question without a usable draft until a newly graded conversation asks it (`sb_conversation_insights.draft_failed`), and a takeover for a new message of the team. A provider that fails, or answers with nothing and no tokens, leaves nobody out.
  - **Manual** (owner clicks Terapkan/Abaikan) or **Copilot** (auto-applies safe suggestions after the nightly analysis, so only when that is on).
- **Automated Follow-up**: 1 gentle follow-up per conversation ever (`sb_followup_sends` PK claim) for idle 3–20h threads where bot spoke last and `sale_opportunity = 1` or the customer wrote in ≥ 4 exchanges. Respects global pause & daily cap (default 30/day; failed ones do not count). One that the channel refused, or that the AI could not write, is tried again in the next sweeps, 3 times in all and only inside the same window; a refused text goes out again as it is, without asking the AI, unless the conversation went on. One that may have arrived (7.7) is not repeated.
- **Start**: `afterWrite` plans the recurring jobs and sets the alarm at the first write after the object starts (`startJobs`): after setup, an update, and a restore (a backup holds the rows of `sb_jobs`, not the alarm). A recurring job that failed for good is planned again. Finished jobs are deleted after 7 days.
- **Watchdog**: if ≥ 3 failed assistant replies in 30 minutes, alerts owner (6h throttle).
- **Auto-Purge**: deletes `sb_messages` older than 90 days nightly, the oldest first, 500 in a write and at most 6,000 a night, so the first night of an old installation stays within the Free Plan. A conversation with an open ticket keeps its messages.

---

## 6. UI & Navigation (`areas: 'combined'`, Indonesian)

All pages live under `/app` and `/admin` in one unified sidebar (`areas: 'combined'`):

- **Operasional**:
  - `Ringkasan` (`/app`): KPI cards (`StatCard`), bot health banner (handoff alert channel status, active channels, pending insights/improvements).
  - `Kotak Masuk` (`/app/inbox`): realtime WebSocket 2-pane inbox, filter (`Semua`, `Perlu manusia`, `Dijeda`, per kanal), search, human reply (auto-pause 1h), 1-click "Kembalikan ke bot" (+ optional context note), AI Co-pilot "Sarankan balasan", tool-call chips.
  - `Prospek` (`/app/leads`): `DataTable` with status pipeline (customizable via Niche Pack), detail drawer, CSV export.
  - `Tiket` (`/app/tickets`): open/resolved escalation tickets linked to inbox threads.
- **Pengetahuan & Produk**:
  - `Basis Pengetahuan` (`/app/kb`): CRUD documents, web crawler import, chunk count, the card "Pencarian makna" with its status, switch, and sync.
  - `Katalog` (`/app/catalog`): CRUD products/services & prices used by `catalogQuery`.
- **Agen & Otomasi**:
  - `Agen Saya` (`/app/agent`): the one place for the AI's settings. Four sections show what is set, each with "Ubah" (a `FormSheet`): Identitas & gaya bahasa, Pengetahuan & instruksi, Koneksi AI, Cara membalas; then what the bot may do (tools). `?atur=koneksi` opens a section. Two tabs (`PageTabs.tsx`): `Pengaturan` (this address) and `Uji Bot` (`/app/agent/uji`).
    - **Uji Bot** (`TestBotPage.tsx`) fills the screen; the page scrolls, the input sticks to the bottom, and the newest message comes into view. The chat lives outside the page (`test-chat.ts`): it survives a visit to Pengaturan, and says so when settings were saved after the last question. A reload ends it. The toast of a save leads there. Without a key, or at the limit, it says so and shows the Pemilik the way to Koneksi AI.
    - An answer there is made as for a customer: the same prompt with the lessons, model choice, limit, and up to 6 rounds with the tools (`answerWithTools`, `agent/turn.ts`, used by both). Only `searchKb` and `catalogQuery` really run (`rehearseTool`), when switched on. For the other tools the page says what would have happened ("Di percakapan sungguhan: tiket dibuat …"); nothing is stored, sent, or changed, and no calendar is opened. Every request counts in Biaya AI and in the price shown. The Tim CS sees no model name.
    - These settings (`agent/settings.ts`) are `hidden` in Pengaturan and saved by `/api/admin/sapabot/agent/settings`, through the starter's own `saveSettings` with a registry in which they are not hidden.
    - A form shows what matters for the choice: no backup fields without a backup, the address for OpenAI-compatible services or when filled, the gateway token with a gateway address or when stored. A hidden field keeps its stored value; a backup set to "Tidak ada" is never asked.
    - "Uji koneksi" also tests unsaved input (same checks as a save, nothing kept) and says in plain words what is wrong.
    - The Tim CS reads who the bot is and how it answers, pauses the bot, and uses Uji Bot. It gets no prompt, address, model, or key state beyond "AI siap" or "AI belum siap". The server refuses it the settings and the switches for the tools.
  - `Wawasan` (`/app/insights`): sentiment/resolution breakdown, bot score, missed KB questions, sales opportunities, "Analisis sekarang" button (Pemilik).
  - `Perbaikan` (`/app/insights/improvements`, below the menu's path so that the menu and the header name it; `/app/improvements` leads there): Flywheel queue (Terapkan / Abaikan: Pemilik), active learned lessons list, switch of the nightly analysis, hour of the daily jobs, Manual vs Copilot toggle.
  - `Kampanye` (`/app/campaigns`): segment preview, free-form (in-window / Telegram / rate-limited GOWA) + Meta WA Cloud template (out-of-window) sender, daily quota indicator, send log. The Tim CS sees the quota and the log.
  - `Balasan Otomatis` (`/app/replies`): fixed replies and menus with a preview (section 7).
- **Pengelolaan (Admin)**:
  - `Koneksi Kanal` (`/admin/channels`): setup & status cards for Telegram, WhatsApp Cloud API, GOWA, Cal.com, and (Phase 5) Meta IG/Messenger.
  - `Statistik & Biaya` (`/admin/costs`): AI use by purpose and by model, model pricing table, monthly USD budget cap.
  - `Pengaturan` (`/admin/settings`): starter settings with SapaBot's scheduled work, campaign cap, and semantic search, the channels' credentials, and Cal.com. The AI's settings are in Agen Saya.
  - `Pengguna`, `Backup`, `Tampilan` (from starter).
- **Between `/app` and `/admin`** a link is a plain `<a href>` (or `window.location`): they are two bundles. (The starter also repairs a router link by loading the page again.) The Tim CS gets no link to `/admin`. `links.test.ts` holds both.

### Roles (decided on 2026-12-28)
The Tim CS (`member`) answers customers; what spends the owner's money, writes to many customers, or changes what the bot is told is the Pemilik's (`admin`).

- **Pemilik only**: everything under `/admin` and `/api/admin/`, and outside it, through `ownerOnly` (`owner-only.ts`, 403 with "Hanya Pemilik yang bisa …"): the switches for the tools, the night (switch, hour, mode), "Analisis sekarang", "Cari perbaikan sekarang", applying and dismissing proposals, removing lessons, sending a campaign, and sending the documents to the search by meaning again. What the Tim CS saves in the knowledge base is still sent by itself.
- **Tim CS**: inbox, tickets, leads, knowledge base, catalog, auto replies, Uji Bot, and "Jeda bot". It reads reports, proposals, lessons, and past campaigns.
- A page shows no control that the server refuses; where it helps, it says the state in words instead. The switch for semantic search and the daily campaign limit are settings, so the Pemilik's.
- `roles.test.ts` finds every write route by itself: a new one is open to the Tim CS unless it is added to the list there.

### Optional Control-Plane API (`/api/control/*`)
- Guarded by `CONTROL_PLANE_TOKEN` (Bearer, fail-closed): `GET /api/control/health` and `GET /api/control/metrics?range=7d|30d|all`.

### Niche Packs (`src/features/sapabot/niches/`)
- Configurable via settings (`sapabot.niche`): `umum` (default), plus starter Indonesian SMB packs (`kuliner`, `klinik`, `properti`, `jasa`) that customize lead labels, pipeline statuses, extra metadata columns, playbook prompt, and default tone without forking code.

---

### WhatsApp customers without a phone number

Status: **approved by the user on 2026-12-23**, built (PLAN step 8.11a) and released as `sapabot/v0.1.2` on 2026-12-24. `sapabot/v0.1.1` and older drop the messages of these customers. Not tried with a real account yet (TC-34).

What Meta does ([business-scoped user ids](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids), as updated on 2026-11-05):

- A customer who turns on a username hides their number. Meta then leaves out `messages[].from` and `contacts[].wa_id`, unless this business number and the customer exchanged a message or call in the last 30 days, or the customer is in Meta's contact book. The same customer can therefore arrive with a number one month and without it the next.
- Every incoming message carries `from_user_id` (also `contacts[].user_id`), username or not: the BSUID, such as `ID.13491208655302741918`. It belongs to one business portfolio, and must be sent back unchanged. `contacts[].profile.username` holds the username.
- A message to a BSUID puts it in `recipient` and leaves out `to`; with both, `to` wins. Every type of message works except authentication templates (error 131062).
- A changed phone number also changes the BSUID. It comes as a message of `type: "system"`, with `system.type` `user_changed_number` or `user_changed_user_id`, `system.user_id` (new), `system.previous_user_id` (old), and `system.wa_id` when the number may be shown.

What SapaBot does:

1. **Finding the conversation**: by BSUID, then by number, then a new one, under the number when there is one and under the BSUID when not. A conversation found by its number remembers the BSUID, so it is found again once the number is hidden. A conversation keeps the key it began with, except after rule 3: one that began under the BSUID stays under it when the number shows up later.
2. **Sending** to a customer who is known only by BSUID uses `recipient`: replies of the bot, the team, follow-ups, and broadcasts alike.
3. **A changed number**: the conversation takes the new number or BSUID. Nothing is stored in the thread, and the bot does not answer. When the customer already wrote from the new number, both conversations stay as they are. A number that passed to someone else is not mixed up with its old owner.
4. **On the pages** the BSUID is never shown as if it were a contact. The Inbox shows the name, else `@username`; the Inbox and Leads show `Nomor disembunyikan` in place of the number; the export leaves the contact empty.

Out of scope: asking the customer for the number (`REQUEST_CONTACT_INFO`), and the parent BSUID of businesses with several portfolios.

| | Check |
|---|---|
| TC-35 | A WhatsApp message without `from` is stored and answered with `recipient` and no `to`; one with `from` still uses `to` |
| TC-36 | The same customer with a number, then without, then with it again: one conversation. A conversation of before the update gets the BSUID with its next message |
| TC-37 | Both kinds of `system` message move the conversation to the new identity, store nothing, and send nothing |
| TC-38 | The Inbox, Leads, and the CSV export show no BSUID as a contact |

## 7. Balasan otomatis (auto replies)

Status: **approved by the user on 2026-12-23**, with the recommendation on all three open questions (decisions 11 to 13). Built in PLAN Phase 8; its status line says how far. The app's language is Indonesian.

Staff write fixed texts that the bot sends word for word, without AI: a **balasan** (one reply, sent when a message matches a keyword) or a **menu** (a text with options that open a reply or a submenu). They work with no AI key and never look at the AI budget.

**Out of scope for now**: images and files; variables in a text (`{nama}`); a flow-diagram editor; opening hours or schedules; templates that staff pick by hand in the Inbox (later, from the same table); any starter change (none is needed).

### 7.1 Decisions

Agreed with the user on 2026-12-23:

1. **Order**: the menu that is open in the conversation, then keywords, then the AI. Text inside a menu that matches nothing goes on to the AI.
2. **An option does one of four things**: sends a reply, opens a submenu, hands over to the AI, or calls a human.
3. **A menu opens** by keyword or on the first message of a new customer.
4. **Buttons** on Telegram and WhatsApp Cloud API, a **numbered list** on GOWA. A typed number works on every channel. (GOWA has `/send/interactive`, but [its own API description](https://github.com/aldinokemal/go-whatsapp-web-multidevice/blob/main/docs/openapi.yaml) calls it experimental and unofficial, with rendering not guaranteed.)
5. **An open menu expires** after 30 minutes without a choice.
6. **One page** with a conversation preview.
7. **Works without AI.** Text and links only.

Settled while writing this section, approved with it:

8. **Staff edit auto replies** (`admin` and `member`), like the knowledge base and the catalog. The settings in 7.8 stay with `admin`.
9. **Every incoming message is stored when it arrives**, also in a paused conversation. v0.1.0 stored it when the buffer was processed, and never in a paused conversation, although the setting "Jeda bot secara global" promises it.
10. **Submenus may form a cycle.** Every step waits for the customer, so a cycle cannot run by itself.

Confirmed by the user on 2026-12-23:

11. **A first message with a question** ("Halo, ada stok kopi?"): the menu goes out at once, and the AI answers the message as well, unless it is only a greeting (a fixed list: halo, hai, permisi, selamat pagi, assalamualaikum, and the like).
12. **The budget cap** gets a setting, `Pakai model hemat` (default, as before: the cap only switches to the cheaper model) or `Hentikan AI` (7.6).
13. **An unanswered message without AI** opens a ticket and alerts the owner, one per conversation while the ticket is open (7.6).

Confirmed by the user on 2026-12-23, after step 8.3:

14. **One first-message entry**: marking an entry as "Sapaan pertama" takes the mark from the one that had it.
15. **A first message with a question** (decision 11): the menu stays open until the AI's answer is sent, then it closes.
16. **A reply found by keyword inside an open menu** carries no `0. Kembali`; "Kembali" then shows that menu.
17. **An option without a target** is refused with `Pilih balasan atau menu untuk "{label}".`

Confirmed by the user on 2026-12-23, after step 8.4:

18. **The same keyword entry within 30 seconds** (7.7) stays unanswered only while no other fixed reply went out in between. Changed on 2026-12-23 from: always.

### 7.2 Data

- `sb_auto_replies`: `id` INTEGER AUTOINCREMENT (never reused: old buttons carry it), `kind` `'reply'|'menu'`, `name`, `body`, `match_mode` `'word'|'exact'|'contains'`, `keywords_json`, `is_welcome` (at most one row, partial unique index), `position`, `enabled`, `hits`, `last_hit_at`, `updated_at`, `updated_by_user_id` (FK `users`, `ON DELETE SET NULL`).
- `sb_auto_options`: `id` INTEGER AUTOINCREMENT, `menu_id` (FK, cascade), `position`, `label`, `action` `'open'|'ai'|'human'`, `target_id` (FK `sb_auto_replies`, for `open`: a reply or a menu), `body` (for `ai` and `human`), `hits`.
- `sb_messages` gets two nullable columns: `auto_ref` (what handled or sent the message: `reply:12`, `menu:4`, `option:31`, `back:4` and `home:1` for "Kembali" and "Menu utama", `notice`, `human`, `limit`, `fallback`) and `send_error` (why the channel refused it).
- Partial index on `sb_messages(created_at, cost_usd) WHERE cost_usd > 0`: the month's AI cost is summed on every AI turn and in v0.1.0 read every message of the month, so fixed replies would make each AI turn dearer.
- `SapabotAgent` storage, per conversation: the open menu (menu id, path, the option ids in the order they were shown, expiry), the "AI chosen" time, the last automatic answer, counters for the limits, and the last 50 delivery ids.

Saving:

- An option keeps its id while its label and action stay the same; its place, target, and text may change.
- Keywords are stored normalized, each once. An empty option text gets the default of 7.5.

**Limits and messages** (checked on save, in the server):

| Rule | Message |
|---|---|
| Name required, at most 60 characters | `Nama wajib diisi, maksimal 60 karakter.` |
| Body required, at most 3,500 characters (body and options then fit in one message on every channel) | `Isi pesan wajib diisi, maksimal 3.500 karakter.` |
| At most 20 keywords, each 1 to 60 characters after normalizing | `Kata kunci maksimal 20, masing-masing 1 sampai 60 karakter.` |
| A menu has 1 to 8 options (8, "Kembali", and "Menu utama" make WhatsApp's 10 rows) | `Menu perlu 1 sampai 8 pilihan.` |
| Label required, at most 20 characters (UTF-16 units) | `Label pilihan wajib diisi, maksimal 20 karakter.` |
| Labels differ after normalizing, hold a letter (a label of digits would be read as a number), and are not "Kembali" or "Menu utama" | `Label "{label}" sudah dipakai atau tidak boleh dipakai.` |
| An option that opens something names it | `Pilih balasan atau menu untuk "{label}".` |
| At most 100 replies and menus | `Maksimal 100 balasan dan menu.` (409) |
| Deleting one that an option opens is refused | `Masih dipakai di menu "{nama}". Hapus pilihannya dulu.` (409) |
| A text that still holds `[LENGKAPI DI SINI]` cannot be switched on | `Lengkapi dulu bagian [LENGKAPI DI SINI] sebelum mengaktifkan.` |
| Unknown id | `Balasan tidak ditemukan.` (404) |

### 7.3 What happens to an incoming message

Messages of one conversation are handled one at a time, in order of arrival. An AI turn that is still running does not hold them up. The first step that applies decides:

1. **Duplicate delivery** (7.7): dropped.
2. **The team wrote from its own phone** (GOWA): 1 hour pause, as today. A GOWA event with `"source": "api"` is the bot's own message and is ignored.
3. The message is **stored** and appears in the Inbox.
4. **Global pause or paused conversation**: the bot sends nothing, fixed replies included. An open menu closes.
5. **A button press**: 7.5.
6. **A menu is open** and the text is one of its numbers or labels: 7.5.
7. **Keywords**: 7.4.
8. **First message of a new customer**: the reply or menu marked "Sapaan pertama". New means that this message created the conversation. On Telegram, `/start` always counts as a first message. Unless the message is only a greeting, it also goes on to step 9, so the AI answers it too (decision 11).
9. **Otherwise** the message waits in the buffer and goes to the AI, as today, or to 7.6 when there is no AI.

- Steps 5 to 8 answer at once; only step 9 waits for the buffer (`bufferSeconds`).
- Only typed text takes steps 6 to 8. A transcribed voice note goes to step 9.
- **What the app cannot read** (sticker, photo, video, document, location, contact, a voice note that nothing transcribed) is stored as a line such as `(pelanggan mengirim stiker: 👍)`, with the caption under it.
  - Without a caption no keyword and no AI sees it. The customer gets `Maaf, asisten otomatis kami belum bisa membaca stiker. Silakan tulis pesan Anda dalam bentuk teks.` (`auto_ref = 'unreadable'`), at most once in 10 minutes, and no ticket. A new customer gets the first-message entry instead, when there is one.
  - With a caption it goes to step 9, and the prompt says that the AI cannot see the rest.
  - A photo from Telegram has the button `Lihat foto` in the Inbox: `/api/sapabot/inbox/:id/photo` fetches it from Telegram for signed-in staff. Nothing is stored. Photos from WhatsApp and GOWA cannot be opened.
- Text already waiting in the buffer when a fixed reply goes out is still answered by the AI (it may hold another question). Without AI it is dropped from the buffer: the customer has just had an answer.
- Before an AI turn starts and again before its answer is sent, the pauses are checked. In a paused conversation the answer is neither sent nor stored.
- A WhatsApp message that is older than 23 hours on arrival is stored and not answered (7.7).

### 7.4 Keywords

- **Normalizing**, for messages, keywords, and labels alike: Unicode NFKC, lower case, everything that is not a letter or a digit becomes a space, repeated spaces become one. So `MENU!`, `/menu`, and `menu` are the same.
- **Mode**, one per reply or menu: `Mengandung kata` (default: the keyword appears as whole words, so "harga" matches "berapa harga kopi" and not "seharga" or "harganya"), `Sama persis` (the whole message is the keyword), `Mengandung` (anywhere, also inside a word).
- **Several keywords**: any one is enough.
- **Two that match**: the list is checked from top to bottom and the first match is the only one sent. Staff change the order with up and down buttons. The page warns, without refusing, when a keyword is also in an entry above: `Kata kunci "{kata}" juga ada di "{nama}", yang dicek lebih dulu.`
- **Escalation keywords** (`sapabot.escalationKeywords`) go first: a message that contains one as whole words skips steps 7 and 8, unless the keyword that would match itself contains the escalation keyword (staff then answered it on purpose). With AI it goes on as today; without AI it calls a human (7.5). The default list holds the natural forms ("mau bicara sama admin", "minta CS", "admin dong"); `NOT_STAFF` in `auto/decide.ts` leaves out what only looks like one ("biaya admin", "bicara sama orang tua").
- **After "hand over to the AI"**: for 30 minutes only `Sama persis` entries match, so the customer's question reaches the AI and "menu" still works.

### 7.5 Menus

**What the customer sees**: the body word for word, then the options in order, numbered from 1. Options that open a switched-off entry are left out; a menu with none left is sent as its body alone. Nothing else is added. One message, never split by `chunkReply`.

| | Telegram | WhatsApp Cloud API | GOWA |
|---|---|---|---|
| Options as | [Inline keyboard](https://core.telegram.org/bots/api#inlinekeyboardmarkup), one button per row | Up to 3 rows: [reply buttons](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-reply-buttons-messages). Otherwise a [list](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-list-messages) | Lines under the body |
| Official limits | `callback_data` 1-64 bytes; text 1-4096 characters; no maximum given for the label or the number of buttons | Buttons: 3, title 20, body 1024. List: 10 rows, title 24, section title 24, button 20, body 4096 | None given for `/send/message` |
| Label shown | `1. Harga` | `1. Harga` (at most 23 characters) | `1. Harga` |
| Above the options | The body, plain text | The body; no header or footer. The list's button says `Lihat pilihan`, its section `Pilihan` | The body and an empty line |

Reply buttons need at most 3 rows, every shown label within 20 characters, and a body within 1,024; if one fails, the list is used. Limits read on 2026-12-23.

**Choosing**

- By button, by number (`2`, `2.`, `2)`), or by the label. A number counts against the options **as they were shown**, also when the menu was edited since.
- `Kembali` (`0`) and `Menu utama` (`00`) are added by the bot, and the words work too. A submenu, and a reply sent from a menu, show `0. Kembali`; from the second submenu on also `00. Menu utama`. "Kembali" after a reply shows the menu it came from. On the first menu both show it again.
- The path is remembered as a list of menus. Opening one that is already in the path goes back to it, so a cycle does not make the path grow.
- After a reply the menu stays open. The 30 minutes start again with each choice. The bot sends nothing when a menu expires.
- The menu **closes** when a text goes on to the AI (a "2" may then answer the AI's question), when a human is called, when the conversation is paused, and when the AI, the team, or a follow-up wrote after it. "Tanya AI" closes it at once. For the first-message menu see decision 15. Without AI a text that matches nothing leaves the menu open.
- A keyword works inside an open menu. A menu found that way starts a new path; for a reply see decision 16.

**Options**

- *Reply or submenu*: sends the current text of the target.
- *Hand over to the AI* (`Tanya AI`): sends the option's text (default `Silakan tulis pertanyaan Anda.`); the next text goes to the AI. When there is no AI (7.6) it works as "call a human".
- *Call a human* (`Hubungi tim`): sends the option's text (default `Baik, tim kami akan membalas di sini.`), opens a ticket like the `handoffHuman` tool (or keeps the one that is open), pauses the conversation for 1 hour, and alerts the owner by Telegram and email. After the hour the bot answers again, as today. A failed alert never stops the reply or the pause.

**Edited, switched off, or deleted while a customer is in it**

- Edited: the choice counts as shown, and the current text is sent. Changing an option's label or action gives it a new id, so an old button never does something its label did not say.
- The chosen option no longer exists, or its target is off: `Pilihan ini sudah tidak tersedia.`, then the current menu, or the first-message menu when that one is off or gone.
- The open menu itself is off or deleted: it counts as closed. A number then gets the line above and the first-message menu, when there is one.

**Old choices**

- A **button** says exactly what was meant, so it works at any age, by the same rules.
- A **number** without an open menu is not a choice. When the last thing sent to the customer was a menu, the bot sends `Menu tadi sudah tidak aktif. Silakan pilih lagi.` and that menu. Otherwise the message goes on to step 7.

**Telegram presses** (`callback_query`): always acknowledged with [`answerCallbackQuery`](https://core.telegram.org/bots/api#answercallbackquery), before anything is sent and also for a duplicate, unknown, or old press or a paused conversation (`Tim kami sedang menangani percakapan ini.`); otherwise the app keeps showing a progress bar. A failed acknowledgement is ignored. Only presses in a private chat count. A webhook set with an `allowed_updates` that lacks `callback_query` never delivers presses: the Telegram card on Koneksi Kanal checks `getWebhookInfo` and says so.

### 7.6 Nothing matches and there is no AI

"No AI" means: no key is saved, or the budget cap stops the AI (decision 12). When the buffer ends the customer gets, once for the whole burst:

1. The text of the setting **Pesan saat tidak ada jawaban**: `Maaf, kami belum bisa menjawab pesan ini secara otomatis. Tim kami akan membalas secepatnya.`
2. Then the menu that is open, otherwise the first-message menu, when there is one.

- Not again within 10 minutes in the same conversation; the messages are still stored.
- It opens a ticket and alerts the owner, unless the conversation already has an open ticket. The conversation is not paused, so menus keep working (decision 13).
- An AI call that fails after the failover (a provider out of credit, for instance), returns no text, or exhausts all tool rounds sends today's apology, which the watchdog counts, then the same menu. It also opens a ticket (`Gangguan AI`) unless the conversation already has an open ticket; owner alerts for `Gangguan AI` are sent at most once per 30 minutes across all conversations (using `sb_rate`, separate from failed sends and the watchdog) and note that other conversations may be affected. Tokens and cost of the AI calls still count. Uji Bot shows when the AI gave no text.
- The setting **Saat batas biaya AI tercapai** is `Pakai model hemat` (default) or `Hentikan AI` (decision 12). Fixed replies work in both.
- Ringkasan calls the bot ready when a channel is connected and either an AI key is saved or an auto reply is on. The banner without a key: `AI belum diatur. Bot hanya mengirim balasan otomatis.`

### 7.7 Duplicates, limits, and the WhatsApp window

- **Duplicate webhook deliveries**: Telegram repeats an [`update_id`](https://core.telegram.org/bots/api#update), Meta retries [for up to 7 days](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview), GOWA keeps `X-Webhook-Request-Id` across retries. The agent remembers the last 50 ids of the conversation (Telegram `update_id`, WhatsApp message `id`, GOWA request id). An id counts as done once the message is stored: a failure before that lets the retry through, a failure after it (a refused send) is not retried, so nothing is sent twice. The stored message carries the delivery id in its own id, so it is not stored again even when the agent stopped before it could remember the delivery. In that case nothing was sent, so a retry within 10 minutes gets the stored fixed reply, without counting it again; a later one gets nothing. GOWA's device alerts keep their claim in `sb_rate`.
- **Several quick messages**: the same text or button again within 5 seconds of its answer, and a second message that matches the same keyword entry within 30 seconds, are stored and not answered. The 30 seconds end early when another fixed reply goes out: "menu", a choice, and "menu" again gets the menu again (decision 18).
- **Anti-spam**: messages answered by steps 5 to 8 do not count for the "3 identical messages" rule (choosing "1" three times is normal). They have their own limits: the 11th fixed reply in 60 seconds is not sent and pauses the conversation for 1 hour (two bots answering each other), and in place of the 100th in 24 hours the existing daily-limit text goes out, with a pause of 12 hours.
- **The daily limit of 60** counts AI answers instead of stored customer messages. In v0.1.0 these were the same number; with messages stored on arrival they no longer are.
- **WhatsApp's 24 hours**: free-form messages, buttons and lists included, are allowed [for 24 hours after the customer's last message](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages#customer-service-windows). A fixed reply always answers a message, so the window is open, except for a delivery that Meta retried late: hence the 23-hour rule in 7.3. Such a message keeps the time it was sent in the thread, and the conversation still moves to the top of the Inbox. The bot never starts a conversation with a menu.
- **A failed send**: every message waits at most 15 seconds for the channel, each part of a long answer by itself. A fixed reply or an answer of the AI that is refused or times out is not repeated, and its reason is kept with the message (`send_error`). For an ordinary reply (not a campaign message, which Riwayat Kampanye lists), the first failure opens one ticket (`Gagal terkirim` or `Belum pasti terkirim`) unless the conversation already has an open ticket; owner alerts for failed sends (both labels together) are sent at most once per 30 minutes across all conversations (separate from `Gangguan AI`) and note that other conversations may be affected. A reply of the team that fails is not stored: whoever wrote it reads the reason at once.
- **What staff read about it**: `send_error` holds the channel's own words, without tokens and passwords (`sendErrorOf`). `explainSendError` (`channels/send-error.ts`) turns them into plain Indonesian when they are read, so failures from before 0.1.4 are explained too. The Inbox, Riwayat Kampanye, and a refused reply of the team show that text; the original is one press away ("Teks asli").
- **Failed, or perhaps arrived**: a refusal (4xx), a channel that is not set up, and a server that was never reached (503, 521, 522, 523, 525, 526, 530, and Meta's 131000 and 131016) mean that nobody got the message. A timeout, a broken connection, and any other 5xx mean that it may have arrived: the Inbox says "Belum pasti terkirim", and nothing sends it again by itself.
- **Campaigns**: a customer is claimed as `unknown` before the send, so an app that stops in between sends nothing twice. The same code sends again to `failed` ones only. A customer has one message per campaign in the thread; a new try replaces the failed one. Failed ones do not count for the daily limit. Rows from before 0.1.4 count as sent: nobody kept what became of them.
- **What WhatsApp Cloud API reports later** (`delivery.ts`, decided on 2026-12-30): Meta takes a message and tells [in a webhook](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status) whether it arrived. Each message, or part of a long answer, keeps Meta's id in `sb_wa_sent`; a report counts by that id only, after the signature check, and never reaches an agent.
  - `failed` marks the message as failed, with its reason in the Inbox. Its campaign or follow-up becomes `failed` too, so the rules above send it again: the same code, or the next sweep (three tries in all). For a non-campaign message, the first failure also opens one ticket unless the conversation already has an open ticket; owner alerts follow the 30-minute outage throttle above.
  - Reports come [late, twice, and in any order](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview). `sent` says nothing. `delivered`, `read`, and `played` mean that it arrived, for good: the id is deleted, so a later `failed` finds nothing. One that comes after `failed` takes the failure back, and no other try of that message counts any more. A repeated `failed` about an earlier try does not touch the try that followed.
  - An answer in several parts is failed when any part is, and says which: "Bagian 2 dari 3 tidak sampai". It stays "Belum pasti" when the sending itself ended without an answer.
  - A `failed` about an id that is not known is kept without a message: it may be faster than the app keeps the id. Otherwise it is of another app on the same number, and changes nothing. Ids are forgotten after 30 days.
  - Whether a message was delivered or read is not shown (it would need a row for each report). Messages sent before 0.1.5 have no id, so nothing is reported about them. GOWA and Telegram report nothing.
- **Refused buttons**: when WhatsApp or Telegram refuses the buttons with a 4xx, the same message goes once more as text with numbered lines. When that fails too, or the first try timed out (it may have arrived), it is not repeated and the Inbox shows the reason.

### 7.8 Page, settings, access

- **Balasan Otomatis** (`/app/replies`, group "Agen AI", after Agen Saya): the list in checking order (name, kind, keywords or "Hanya dari menu", "Sapaan pertama", times used, on/off, move, edit, delete), a form in a `FormSheet`, and the preview beside it (below it on a phone).
- The menu form edits all options in one place: label, action, target. "Tulis balasan baru" makes a new reply without leaving the form. A menu is saved whole.
- **Preview** (`Pratinjau`): type or press as a customer on Telegram, WhatsApp, or GOWA. It runs the same decision code as real messages on what is saved, with a switch `Sertakan yang nonaktif`. It writes nothing, sends nothing, and calls no AI: it shows `Diteruskan ke AI`, `Memanggil tim`, or the text of 7.6. After `Memanggil tim` it stays silent, as the bot does. A button (`Mulai lagi`) starts over as a new customer. The limits of 7.7 (repeats, 10 a minute) and the 10 minutes of 7.6 are left out, so staff can press as fast as they like.
- **Uji Bot** tries the AI and its searches, not the fixed replies, and says so with a link to the preview.
- **Settings** (section SapaBot, `admin`): `Pesan saat tidak ada jawaban` (at most 500 characters), and `Saat batas biaya AI tercapai` in the AI section.
- Both roles read, write, and preview through `/api/sapabot/auto-replies/*`. Without a session: 401.

**Examples**: on an empty page, `Pakai contoh untuk {jenis usaha}` adds one menu with 3 or 4 options and their replies for the current niche pack, all switched off, with `[LENGKAPI DI SINI]` where the business must fill something in. They are constants next to `niches.ts`.

### 7.9 Inbox, AI history, statistics

- **Inbox**: a fixed reply appears as a SapaBot message with a badge `Balasan otomatis: {nama}`; a menu is stored as the customer read it, with its numbered lines. A press is stored as the option's label. A typed number stays as typed, with the label beside it. A refused message shows `Gagal terkirim: {alasan}`, and the conversation list shows `Gagal terkirim` or `Belum pasti terkirim` while the newest outgoing message failed or may not have arrived (it clears when a later message of the bot or team succeeds or is reported as delivered).
- **What the AI reads**: the same rows, as ordinary history. When the history holds fixed replies, the system prompt gets one more line: they were sent automatically, do not repeat them, and do not write numbered menus.
- **Costs**: no model, no tokens, cost 0. They appear in neither Biaya AI nor the budget. Each entry and option counts its own uses.
- **Automation**: opening a menu and choosing from it do not count as customer messages for the follow-up ("at least 4 messages"); a question that a keyword answers does. And a conversation with fixed replies only is not sent to the Insights Analyzer, which would cost AI tokens.

### 7.10 Free Plan

- The active entries and options are kept in the memory of `Db` (`WeakMap<SqlStorage, ...>`) and dropped on every save, so matching reads 0 rows. Loading them after a restart or a save reads at most 900 rows.
- One RPC (`sapabotReceive`) stores the message, decides, stores the fixed reply, and counts the use.
- Measured on local workerd (2026-12-23): storing a message writes 4 rows (indexes included), updating the conversation 2, a use count 1. An answered message therefore writes **11 rows** in `Db`, plus at most 2 in the agent; the 100,000 rows a day allow about 7,500 answered messages. It reads 6 rows (measured in step 8.4), besides the channel's settings, which the webhook reads today as well.
- **A WhatsApp message and its reports** (measured on local workerd, 2026-12-30; the reads include 3 for the channel's settings, which every webhook call read before too): keeping the id writes 1 row. `sent` reads 3 rows and writes 0; `delivered` 5 and 1 (the id goes, which the nightly clean-up would have to do otherwise); a later `read` 3 and 0; `failed` 6 and 2, or 8 and 3 for a campaign; a repeat 4 and 0. So a message costs 2 rows written however many reports come. Open pages refresh only when a report changed something.
- The daily AI limit reads a conversation's whole last 24 hours, so it is checked before an AI turn, not for every message.

### 7.11 Acceptance

Proved by Vitest through `call()` or RPC with a stubbed `fetch`, unless marked (browser) or (channel: a real account).

| | Check |
|---|---|
| TC-01 | "BERAPA harga, kak?" matches the word "harga"; "seharga" and "harganya" do not; `Mengandung` matches both; `Sama persis` only "harga" and "Harga!" |
| TC-02 | Any of several keywords is enough. With two matching entries only the upper one is sent; after moving the other one up, that one |
| TC-03 | A fixed reply is sent during the webhook call, byte for byte as saved, in one message, with no AI call |
| TC-04 | "harga" and "harga berapa" within 30 seconds: both stored, one reply. With another fixed reply in between: two. "1" twice within 5 seconds: one choice |
| TC-05 | A text in the buffer followed by a keyword: the reply goes at once, and the AI later answers the first text |
| TC-06 | A message that arrives during an AI turn is stored and answered, not lost |
| TC-07 | Global pause and conversation pause: the message is stored, nothing is sent, the open menu is closed |
| TC-08 | A pause set while the AI is working stops its answer |
| TC-09 | "mau refund, jam buka?" skips the entry "jam buka"; an entry with the keyword "refund" answers it |
| TC-10 | First message of a new customer gets the first-message entry; the second message and an existing customer do not; `/start` does; a keyword match wins over it. "Halo" gets the entry alone; "Halo, ada stok kopi?" gets the entry and then an answer of the AI |
| TC-11 | In an open menu a number, a number with a dot, and the label each choose. Text that matches nothing reaches the AI and closes the menu |
| TC-12 | "0" and "00" and their buttons work after a submenu and after a reply; in a cycle A, B, A, "0" does not walk an endless path |
| TC-13 | After 31 minutes "1" is not a choice: the menu is sent again with the notice. "1" after an AI answer goes to the AI |
| TC-14 | Menu edited, option removed, target off, menu off, menu deleted: each gives the result in 7.5; the number counts as shown. After a label is changed, its old button gives the notice |
| TC-15 | "Call a human": text sent, one ticket, 1 hour pause, owner alerted by Telegram and by email; a failing alert changes nothing else |
| TC-16 | "Hand over to the AI": the next text goes to the AI even when it holds a keyword; "menu" as `Sama persis` still opens the menu |
| TC-17 | The same Telegram update, WhatsApp message, and GOWA request delivered twice: one stored message, one reply. A delivery that failed before storing succeeds on retry |
| TC-18 | Every callback query is acknowledged: valid, duplicate, unknown data, deleted option, paused conversation. One from a group does nothing else. The Telegram card warns when `allowed_updates` lacks `callback_query` |
| TC-19 | WhatsApp: 3 short options give reply buttons; 4 options, a label that shows as 21 characters, or a body of 1,025 give a list; 8 options with both navigation rows give 10 rows |
| TC-20 | GOWA gets the body and numbered lines. A GOWA event with `source: "api"` does not pause the conversation |
| TC-21 | A 4xx on the buttons sends the numbered text once; a second refusal is stored and shown; a timeout is not repeated |
| TC-22 | Without an AI key: keywords and menus work; an unmatched burst gets the fallback and the menu once in 10 minutes and one ticket. Ringkasan calls the bot ready |
| TC-23 | Without an AI key an escalation keyword and the option "Tanya AI" call a human. With `Hentikan AI` and the budget used up, TC-22 holds too |
| TC-24 | Choosing "1" three times does not pause; the 11th fixed reply in a minute pauses for 1 hour; the 100th in a day sends the daily-limit text |
| TC-25 | A WhatsApp message with a timestamp 23 hours old is stored and not answered |
| TC-26 | Every limit in 7.2 answers with its message; deleting an entry in use is refused; a keyword that an upper entry has gives the warning |
| TC-27 | `member` can create, edit, and preview, and cannot change the settings (403); without a session 401 |
| TC-28 | The preview gives the same result as a real message, and leaves no row, no send, and no AI call |
| TC-29 | The Inbox thread carries the entry's name, the label for a typed number, and the send error. The AI request holds the fixed replies and the extra prompt line |
| TC-30 | Fixed replies leave the cost report and the budget unchanged; a menu-only conversation is not picked for insights or follow-up |
| TC-31 | 100 entries: the second matching message reads no row of the two tables; an edit is used by the next message. An answered message writes at most 13 rows |
| TC-32 | The examples of each niche are valid, arrive switched off, and cannot be switched on before the gaps are filled |
| TC-33 | (browser) Build a menu with a submenu, try it in the preview, and see it in the Inbox, on a desktop and on a phone |
| TC-34 | (channel) Buttons, list, and numbers on a real Telegram bot, WhatsApp Cloud number, and GOWA device |

### 7.12 Open questions

None. The three questions of the draft became decisions 11 to 13.
