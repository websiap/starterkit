# SapaBot — Implementation Plan

Status: Phases 0-4, 6, and 7 are released as `sapabot/v0.1.0`. Phase 8 (SPEC section 7, approved on 2026-12-23): steps 8.1 and 8.2 are released as `sapabot/v0.1.1`; steps 8.3, 8.4, and 8.11a as `sapabot/v0.1.2`; steps 8.5 to 8.11i as `sapabot/v0.1.3`; step 8.13 as `sapabot/v0.1.4`; step 8.14 as `sapabot/v0.1.5`. **Next: step 8.12**, which needs the user's channel accounts. Phase 5 is optional.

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

## Phase 8: Balasan otomatis (auto replies and menus)

Builds `SPEC.md` section 7 in `src/features/sapabot/`. The user approved section 7 on 2026-12-23, with decisions 11 to 13. Steps 8.1 and 8.2 are bug fixes, released on their own as v0.1.1. No starter change is needed. One session per step; each ends with `bun run check` and `bun run test`.

**Reuse** (copy the approach and its tests, never import across branches). Searched on 2026-12-23 in all `origin/usecase/*` branches: none has Telegram buttons or callback queries, WhatsApp interactive messages, or canned replies, so those parts are new.

| Piece | From |
|---|---|
| Ordered rules, first match wins, validation, move up and down, use count | `usecase/mailbox`: `src/features/mailbox-rules/contract.ts` (`parseRule`, `matches`), `server.ts` (`moveRule`, `verdict`), `rules.test.ts` |
| Rule list that also reads well on a phone | `usecase/akuntansi`: `src/features/banking/app/BankRules.tsx`, `RuleSheet.tsx` |
| Entries kept in Durable Object memory | `usecase/pintaslink`: `src/features/pintaslink/links.ts` (`resolveCache`); `usecase/shopkit`: `src/features/shopkit/cache.ts` |
| Bot API call that never leaks the token, and a `fetch` stub that records calls | `usecase/mailbox`: `src/features/mailbox-telegram/telegram.ts` (`telegramCall`), `telegram.test.ts` |
| Option rows with add, move, and phone cards | `main`: `src/ui/line-editor/LineEditor.tsx`; also `FormSheet`, `ConfirmDialog`, `RowActions`, `EmptyState` |
| Email to the owner | `main`: `enqueueMail` and `mailDeliver` (`src/features/mail/`) |
| Ticket and owner alert, placeholder marker, chat bubbles | this plugin: `agent/tools.ts` (`handoffHuman`), `automation/flywheel.ts` (`PLACEHOLDER_MARKER`), `app/AgentPage.tsx` |

Looked at and not used: `usecase/jagawp` (its keyword checks a web page), `usecase/server-manager` and `usecase/flowkit` (Telegram text only).

- [x] **8.1 No lost messages.** Migration `sapabot_0005_inbound` (`auto_ref`, `send_error`, the partial cost index; the month query gets `cost_usd > 0`). RPC `sapabotReceive` (write, added to `NOTIFY_METHODS`) finds or creates the conversation and stores the message on arrival, also when paused. `agent.ts`: one message at a time per conversation; state changes re-read the state first (`processBuffer` of v0.1.0 saved its old copy after the AI turn and so erased messages that arrived meanwhile); pauses checked before the turn and before the send. The daily limit counts AI answers and is checked before the turn; repeat spam and follow-up count exchanges; insights need an answer since the last analysis. History now has one row per message: join consecutive customer rows before the AI call.
  Exit: a message sent during an AI turn or a pause is in the Inbox, and the first is answered. Tests: TC-06, TC-07 (without menus), TC-08.
- [x] **8.2 Duplicates, takeover, owner alert.** Delivery ids from the three adapters, kept in the agent (GOWA message events stop using `sb_rate`; device alerts keep it). Ignore GOWA `source: "api"`. WhatsApp timestamp and the 23-hour rule. `notifyOwner` sends email through `enqueueMail`: v0.1.0 calls `queueMail`, which does not exist, so no email alert has ever been sent. A `mail_delivery` job sends the outbox.
  Exit: the same webhook twice stores one message; a ticket puts an email in the outbox. Tests: TC-17 (one stored message), TC-20 (`source: "api"`), TC-25; the email half of TC-15.
- [x] **8.3 Data and decision code.** Migration `sapabot_0006_auto_replies`. `auto/contract.ts` (validation, normalizing), `auto/server.ts` (list, save, move, delete, use count, memory cache), `auto/decide.ts` (pure: entries, conversation state, message, time in; what to send and the next state out). Routes under `/api/sapabot/auto-replies`.
  Exit: entries can be managed through the API, and `decide` covers 7.3 to 7.5 in unit tests. Tests: TC-01, TC-02, TC-09, TC-26, TC-27 (entries).
- [x] **8.4 Single replies, live.** `sapabotReceive` runs `decide` and stores the reply in the same call; the agent sends it as text. First-message entry, repeat and loop limits, cached reads.
  Built in `auto/limits.ts` (`answerWithin`: `decide` plus the limits of 7.7) and `receiveMessage` in `conversations.ts`. Menus are left out there by one filter on `kind`, which 8.5 removes; `hasAi: true` waits for 8.6.
  Exit: a keyword is answered during the webhook call on all three channels. Tests: TC-03, TC-04 (keywords), TC-05, TC-10, TC-24 (limits), TC-31.
- [x] **8.5 Menus with numbers.** Open menu in the agent's state, numbered text on every channel, back and main menu, expiry, edits and deletions under an open menu.
  An open menu closes when anything but a fixed reply was written after it (the AI, the team, a follow-up): `withMenuOnScreen` in `conversations.ts` reads this from the thread, because the agent does not see all of them.
  The 30-second rule of 7.7 no longer stands in the way of "menu", a choice, and "menu" again (decision 18, built already in `auto/limits.ts`).
  Exit: a menu with a submenu works by typing alone, GOWA included. Tests: TC-04 (choices), TC-07 (menus), TC-11 to TC-14, TC-20, TC-24 (choices).
- [x] **8.6 Human, AI, and no AI.** The options "Hubungi tim" and "Tanya AI", the fallback, escalation keywords without AI, the two settings, Ringkasan's banner.
  `sapabotReceive` pauses and opens the ticket in the same transaction as the reply; the agent alerts the owner after the send. `sapabotNoAnswer` holds the fallback of 7.6. With `Hentikan AI` and the budget used up, `resolvePrimaryEndpoint` gives nothing, so follow-ups, insights, Uji bot, and suggestions stop too.
  Exit: a deploy without an AI key serves customers. Tests: TC-15, TC-16, TC-22, TC-23, TC-27 (settings).
- [x] **8.7 Telegram buttons.** Inline keyboard, `callback_query` parsing, acknowledgement, the `getWebhookInfo` check on Koneksi Kanal, numbered text after a refusal.
  An adapter with `sendMenu` sends options to press; `sendFixedReply` in `channels/sender.ts` goes on with numbered text after a `ChannelRefusal` with a 4xx. The agent acknowledges a press after storing it, the route one that it does not take in (a group).
  Exit: every kind of press is acknowledged. Tests: TC-17 (presses), TC-18, TC-21 (Telegram).
- [x] **8.8 WhatsApp buttons and lists.** Reply buttons or list by the rule in 7.5; read the reply's `id`, not only its title.
  The shape is in `channels/whatsapp-menu.ts` (pure), so the preview of 8.9 can draw the same. A button id that is not of a menu counts as text.
  Exit: each shape stays within Meta's limits. Tests: TC-19, TC-21 (WhatsApp).
- [x] **8.9 Page and preview.** `/app/replies` with list, form, and preview; the note on Uji bot.
  `app/RepliesPage.tsx`, `ReplyForm.tsx`, and `ReplyPreview.tsx`. The preview (`auto/preview.ts`) runs `decide` and `noAnswer` on the server; the page keeps the customer's state and sends it along.
  Exit: staff build and try a menu without a channel. Tests: TC-28, TC-33 (browser).
- [x] **8.10 Inbox, AI history, automation.** The Inbox scrolls 84 px sideways at 375 px (already in v0.1.0): fix it here. Badges and send errors in the thread, the extra prompt line, the insights and follow-up queries.
  `sapabotThread` adds the names (`auto_name`) to the messages; `fixedRepliesNote` in `agent/prompt.ts` is the extra line, also for \"Sarankan\". Koneksi Kanal scrolled sideways on a phone too: fixed in 8.9.
  Exit: staff see what was sent and why. Tests: TC-29, TC-30.
- [x] **8.11 Examples.** One set per niche pack.
  The texts are in `niche-examples.ts`; the user may still correct them. Only an empty list takes them, so a second click adds nothing.
  Exit: a new shop has a menu to fill in after one click. Tests: TC-32.
- [x] **8.11a WhatsApp customers with a hidden number.** SPEC section 5, "WhatsApp customers without a phone number", approved by the user on 2026-12-23 and built before the menus. Not part of auto replies.
  Migration `sapabot_0007_wa_user_id`. The webhook asks `sapabotWaChannelUserId` which conversation a customer belongs to before it picks the agent, because the agent is named after `channel_user_id`; `sapabotChangeWaIdentity` follows a changed number. `isWaUserId` in `contract.ts` tells a BSUID from a number, for sending and for the pages.
  Exit: a customer with a username is answered, and stays in one conversation when the number appears or disappears. Tests: TC-35 to TC-38; the real send belongs to 8.12.
- [x] **8.11b Fixes for 0.1.3**, approved by the user on 2026-12-27 after the first public try. SPEC section 5 (connecting Telegram, automated loops), 7.3, and 7.4. Migration `sapabot_0008_attachments`.
  Exit: a Telegram bot is connected with the token alone, and nobody else can send messages in. Tests: `telegram-connection.test.ts`, `jobs.test.ts`, and the last part of `inbound.test.ts`.
- [x] **8.11c The nightly analysis is off at first**, approved by the user on 2026-12-27: `sapabot.nightlyAnalysis`, a switch on Perbaikan Otomatis. SPEC section 5 (automated loops). No migration.
  Exit: with the switch off a night asks no AI and still deletes old messages. Tests: `jobs.test.ts`, "the nightly analysis".
- [x] **8.11d What the AI costs**, approved by the user on 2026-12-27: every request counts, the cap holds for background work, the search asks nothing twice, only the Pemilik sets the night, the buttons say why nothing came. SPEC sections 3 (Budget Guard) and 5. Migration `sapabot_0009_ai_usage`.
  Exit: `ai-costs.test.ts`; the update from v0.1.2 keeps the month's cost.
- [x] **8.11e Links and unusable answers**, approved by the user on 2026-12-27: links between `/app` and `/admin` load the whole page, the Tim CS sees none to `/admin`, and what the AI answered in an unusable form is not asked again and again. SPEC section 5.
  Exit: `links.test.ts`, `ai-costs.test.ts`; every link of the main pages pressed in a browser as both roles.
- [x] **8.11f The topic, plain text, and Agen Saya**, approved by the user on 2026-12-28 after trying the bot with a real AI: it serves the business only, its replies carry no Markdown, and Agen Saya holds every AI setting. SPEC section 5 ("What the bot talks about") and section 6. No migration.
  Exit: `agent.test.ts`; pressed through on a built app as Pemilik and Tim CS at 390x660 and 1280x620.
- [x] **8.11g What the Tim CS may do**, decided by the user on 2026-12-28: campaigns, analysis, and decisions about improvements are the Pemilik's, on the server and on the pages. SPEC section 6, "Roles". Uji Bot is a tab of its own on Agen Saya and searches like a real answer, without doing anything else. No migration.
- [x] **8.11h Search by meaning, tried for real**, approved by the user on 2026-12-28: a temporary Vectorize index of their own account, deleted again. What the test found wrong is repaired: SPEC section 5, "Pencarian makna". No migration.
- [x] **8.11i Sending again is the Pemilik's**, decided by the user on 2026-12-28: "Sinkronkan" and "Bangun ulang" of Pencarian makna. The switch stays off at first. No migration.
  Exit: `roles.test.ts`, `links.test.ts`, `test-chat.test.ts`, `uji-bot.test.ts`; pages, menus, and the command palette pressed through as both roles at 390 and 1280 px.

- [ ] **8.12 Real channels.** TC-34 with the user's accounts; update `installer.json` and the handoff. The Graph API version is v26.0 since step 8.13 (`GRAPH_API` in `channels/whatsapp.ts`), not tried with a real account. Send to a `recipient` as well: Meta names no lowest version for it.

- [x] **8.13 Failed sends, for 0.1.4**, asked by the user on 2026-12-30. Graph API v26.0; reasons in plain words; campaigns and follow-ups that failed go out again, and are shown. Migrations `sapabot_0010_campaign_status` and `sapabot_0011_followup_status`. Rules: SPEC 7.7.
  Exit: `send-error.test.ts`, `failed-sends.test.ts`, `channels-agent.test.ts` (version).

- [x] **8.14 WhatsApp's delivery reports, for 0.1.5**, asked by the user on 2026-12-30. A message that Meta took and did not deliver no longer reads as sent: Inbox, campaigns, follow-ups. Answers of the AI and replies of the team wait 15 seconds at most. Migration `sapabot_0012_wa_sent`. Rules: SPEC 7.7; costs: 7.10.
  Exit: `delivery.test.ts`, `jobs.test.ts` (nightly clean-up).

## Later

- Templates that staff pick by hand in the Inbox, from the same texts.
- Images and files in replies.

## Release

- [x] `sapabot/v0.1.0`: tagged on 2026-12-13 at `32d0cea164` and pushed.
- [x] `sapabot/v0.1.1`: the bug fixes of steps 8.1 and 8.2, tagged on 2026-12-23 at `d3aeb1ab87` and pushed; the Release workflow passed and uploaded the installer package.
- [x] `sapabot/v0.1.2`: WhatsApp customers who hide their number (step 8.11a), on top of steps 8.3 and 8.4 without a page. Tagged on 2026-12-24 at `880969eb42` and pushed; the Release workflow passed and uploaded the installer package.
- [x] `sapabot/v0.1.3`: the version with auto replies (steps 8.5 to 8.11i), at `3ae52ecc2e`.
- [x] `sapabot/v0.1.4`: failed sends (step 8.13), tagged on 2026-12-30 at `7bc06abc7f` and pushed; the Release workflow passed and uploaded the installer package.

---

## Log
- **2026-12-30**: Released `sapabot/v0.1.5` (step 8.14) at `ffc73f777b`. The one fault that no test had caught was put in again first: the new test catches it.
- **2026-12-30**: Step 8.14 built from Meta's status webhook reference, its rules for the order of reports, and its error codes, read that day. An arrival deletes the id: the nightly clean-up would have to delete that row anyway, so remembering "it arrived" costs nothing extra. 21 faults were put in on purpose; 20 were caught, and the 21st got a test. Tried with signed webhooks against a local copy, never with a real WhatsApp account.
- **2026-12-30**: Released `sapabot/v0.1.4` (step 8.13) at `7bc06abc7f`.
- **2026-12-30**: Step 8.13 built. Both faults were first seen in a test on the code of 0.1.3: the second send of a campaign skipped the refused customer as a duplicate, and the history counted that customer as "terkirim". For the Graph API, Meta's [version list](https://developers.facebook.com/docs/graph-api/changelog/versions), the changelogs of v22.0 to v26.0, and the [WhatsApp changelog](https://developers.facebook.com/documentation/business-messaging/whatsapp/changelog) up to 2026-12-23 were read: nothing this app sends or reads changed. From v24.0 on, status webhooks leave out `conversation`, which the app does not read. v26.0 drops `pretty`, `debug`, `date_format`, `/?ids=`, and ETags, which it does not use. Meta's examples already say v27.0, which its version list does not have.
- **2026-12-28**: Fixed the CI of `ef33244268`: all tests passed, but the search by meaning and the AI client handed on a promise that was refused at once, which Vitest counts as an unhandled rejection. Both now await it.
- **2026-12-28**: Step 8.11i built: `ownerOnly` on `kb/reindex`, no button for the Tim CS. What they save is still sent by itself. The notes of 0.1.3 tell owners who had Vectorize on in 0.1.2 that documents are now sent by themselves.
- **2026-12-28**: Step 8.11h built after a test with real Workers AI and Vectorize: 20 invented shop documents, 25 questions (reworded, typing errors, Javanese, English, codes, 5 without an answer). Of the 20 with an answer, the right document came first for 5 with keywords alone and 11 with both, and among the first three for 9 and 19. After the repairs: first 7 and 15, among the first three 8 and 20; no question got worse with the switch on. Of the 5 without an answer, 4 still get the nearest passages, so the tool now tells the AI what they are. Repaired: a changed document was not found by meaning until somebody pressed the button; no floor for the score; no limit on the wait; a code was cut in pieces (`BRW-02` gave BRW-01 first); raw provider errors on the page; nothing told the owner that it uses their Cloudflare allowance. A search took about 0.85 s instead of 0.02 s, through Wrangler's remote connection. The Neurons used and the account's plan could not be seen. The index is deleted, the other indexes are unchanged.
- **2026-12-28**: Step 8.11g built: `ownerOnly` on eight routes; the pages of the Tim CS show the state in words instead of controls that are refused. In 0.1.2 the Tim CS could do all of it, so the notes of 0.1.3 say so. Uji Bot moved from the bottom of Agen Saya to the tab `/app/agent/uji`; its chat outlives the page. The agent's rounds with the tools became `answerWithTools`, which Uji Bot uses too; a tool that is switched off is now refused also when the AI asks for it anyway.
- **2026-12-28**: Follow-up of 8.11f: the server refuses the Tim CS the switches under "Kemampuan bot", which the page already hid. All write routes outside `/api/admin/` were compared with their pages; what remains is in the handoff.
- **2026-12-28**: Step 8.11f built. The user had asked Uji Bot for a recipe and got one, with raw `**`: the prompt had no rule about the topic. Asked again with the user's own AI key on the public try: off-topic requests, role play, and requests for the instructions were refused, shop questions were not; the rule against invented products came from a first answer that confirmed a cake nobody had listed. The four boxes on Agen Saya were not recognised as settings.
- **2026-12-27**: Step 8.11e built. The user found the dead link "Hubungkan Kanal" in the public try; earlier browser checks opened pages by address only. Press the links too.
- **2026-12-27**: Step 8.11d built. 13 faults put in on purpose were each caught; screens checked at 360, 390, and 1280 px as both roles, light and dark; v0.1.2 with data updated in place.
- **2026-12-27**: Step 8.11c built: the nightly analysis, the search for improvements, and Copilot run only when the owner switches them on. The pages, the settings, and the notes of 0.1.3 say so.
- **2026-12-27**: Step 8.11b built. Telegram connects itself and refuses every call without its secret; an installation without one gets it by itself. Stickers, photos, and files stay in the Inbox and get an answer; the recurring jobs start by themselves; the deletion after 90 days runs in portions; natural ways to ask for a person; no more claim that WhatsApp replies are free. 13 faults put in on purpose were each caught. Screens checked at 390 and 1280 px, light and dark, against a program that plays Telegram; no real account used.
- **2026-12-26**: Public signup closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count (an account reads every conversation and lead and writes to customers). Test: `closed-signup.test.ts`. Release notes for 0.1.3 written; they also describe auto replies, which that version would carry.
- **2026-12-24**: Released `sapabot/v0.1.2` (steps 8.3, 8.4, and 8.11a) at `880969eb42`, before the menus, by the user's decision.
- **2026-12-23**: Step 8.11 built: an empty page offers a menu with replies for the kind of business, switched off until the gaps are filled. Checked in the browser at 1280 and 375 px on a copy of the local data. Steps 8.5 to 8.11 are done; no real account was used.
- **2026-12-23**: Step 8.10 built: the Inbox names the fixed reply behind a message, shows the label of a typed number and why a send failed; the AI knows which answers were not its own; menus start no analysis and no follow-up. Checked in the browser at 1280, 768, and 375 px on a copy of the local data, with a stand-in for GOWA: no sideways scroll any more.
- **2026-12-23**: Step 8.9 built: the page Balasan Otomatis with its form and preview. Checked in the browser at 1280, 768, and 375 px on a copy of the local data: a menu with a submenu and a new reply written from the form, all three channels in the preview.
- **2026-12-23**: Step 8.8 built: menus have reply buttons or a list on WhatsApp Cloud API. No real account used.
- **2026-12-23**: Step 8.7 built: menus have buttons on Telegram, and every press is acknowledged.
- **2026-12-23**: Step 8.6 built: "Hubungi tim", "Tanya AI", and customers served without an AI key.
- **2026-12-23**: Step 8.5 built: menus with submenus, back, and main menu work by typing on all three channels.
- **2026-12-23**: Step 8.11a built: WhatsApp customers who hide their number are answered and keep one conversation (TC-35 to TC-38; seven faults put in on purpose were each caught). Inbox and Leads checked in the browser at 1280 and 375 px on a copy of the local data. No real account used. The 30-second rule of 7.7 relaxed (decision 18, `a4e43b31f7`).
- **2026-12-23**: Step 8.4 built: replies found by keyword and the first-message reply go out during the webhook call, with the limits of 7.7. Without entries nothing changed: the same scripted conversation gives the same result on the code of v0.1.1, on three channels. An answered message writes 11 rows and reads 6. Step 8.11a (hidden WhatsApp numbers) planned from Meta's documentation. The user confirmed the four choices of step 8.3 (decisions 14 to 17).
- **2026-12-23**: Step 8.3 built: migration `sapabot_0006_auto_replies`, `auto/` (validation, storage with the active entries in memory, `decide`), and the routes under `/api/sapabot/auto-replies`. Nothing uses it for real messages yet. 25 tests; five faults put in on purpose were each caught.
- **2026-12-23**: Released `sapabot/v0.1.1` (steps 8.1 and 8.2) at `d3aeb1ab87`.
- **2026-12-23**: Step 8.2 built: a delivery is handled once on all three channels, GOWA's `source: "api"` no longer pauses, late WhatsApp messages are not answered, and the owner's email alert is sent for the first time. 12 of its tests fail on the code before it. Checked in the browser on fake local data: a paused conversation shows a new message at once, at 1280 and 375 px.
- **2026-12-23**: User approved SPEC section 7 with the recommendation on its three open questions. Step 8.1 built: migration `sapabot_0005_inbound`, every message stored on arrival, no message lost during an AI turn, late answers held back by a pause. 16 of the 19 tests in `inbound.test.ts` fail on v0.1.0.
- **2026-12-23**: Requirements (SPEC section 7) and this plan's Phase 8 written for auto replies and menus. Documents only, no code. Channel limits read from the official documentation; row costs measured on local workerd.
- **2026-12-13**: UI/UX browser review & inline-editing polish via `ego-browser`: inline `FormSheet` drawers on every channel card in `/admin/sapabot/channels` (Telegram, WA Cloud, GOWA, Cal.com, Owner Alerts) and on all 4 clickable pipeline nodes in `/app/agent`, friendly Indonesian tool labels, streamlined sidebar (`nav.hide: ['/app/mcp']`, paired tabs for `Pengetahuan & Katalog` and `Wawasan & Perbaikan`, mobile bottom nav), inline Vectorize toggle in `/app/kb`, accurate 3-step setup checklist & clickable KPI cards in `/app`, widened Leads search input, labeled custom model price columns in `/admin/sapabot/costs`, and helpful empty-state CTAs in `/app/inbox`. Verified in `ego-browser`, `bun run check`, `bun run init-project --check`, `bun run build`, and `bun run test` (67 files / 618 passed).
- **2026-12-13**: Phase 7 built and verified (`bun run check`, `bun run init-project --check`, `bun run build`, `bun run test` 67 files / 618 passed): migration `sapabot_0004_campaigns` (`sb_tracked_links`, `sb_template_sends`), segmented broadcast campaigns with anti-duplicate lock & GOWA rate-limit safety (`campaigns.ts`, `/app/campaigns`, `/l/:code`), interactive Visual Agent Pipeline + tool toggles + global pause in `/app/agent`, token cost report & custom model pricing (`/admin/sapabot/costs`, `costs.ts`), and `campaigns-costs.test.ts`.
- **2026-12-13**: Phase 6 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 66 files / 616 passed): migration `sapabot_0003_automation` (`sb_jobs`, `sb_conversation_insights`, `sb_customer_facts`, `sb_improvement_suggestions`, `sb_followup_sends`), durable job runner via `alarm` (`jobs.ts`, `automation/runner.ts`), Insights Analyzer (`automation/insights.ts`, `/app/insights`), Self-Improvement Flywheel (`automation/flywheel.ts`, Manual vs Copilot, `/app/improvements`), Automated Follow-up (`automation/followup.ts`), Watchdog (`automation/watchdog.ts`), 90-day message auto-purge, customer memory + learned lessons wired into `SapabotAgent`, and `automation.test.ts`.
- **2026-12-13**: Phase 4 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 65 files / 612 passed): WebSocket live fan-out (`live.ts`, `init`/`fetch`/`webSocketMessage`/`afterWrite`, `/api/sapabot/live`, `useLiveInbox.ts`), realtime 2-pane Live Inbox (`/app/inbox` with human reply + 1h pause, 1-click resume + optional context note, AI Co-pilot suggest reply), Niche Packs (`niches.ts`: `umum`, `kuliner`, `klinik`, `properti`, `jasa`), Leads (`/app/leads` + formula-safe CSV export), Tickets (`/app/tickets`), upgraded Overview (`/app`), and `inbox-crm.test.ts`.
- **2026-12-13**: Phase 3 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 64 files / 609 passed): `SapabotAgent` DO (debounce buffer + stranded-alarm rescue + anti-spam + Whisper audio + 6-round tool loop + reply chunker), all 7 tools (`searchKb`, `catalogQuery`, `captureLead`, `scheduleAppointment`/Cal.com + ID/EN natural date resolver, `handoffHuman` + Telegram/SMTP owner notify, `pauseBot`, `snoozeUser`), 3 MVP channel adapters (`telegram`, `whatsapp` + signed media proxy, `gowa` with anti-replay HMAC, request-id dedupe, `is_from_me` takeover, & device disconnect alerts), `serverApi` webhooks, `/admin/sapabot/channels` UI, and `channels-agent.test.ts`.
- **2026-12-13**: Phase 2 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 63 files / 602 passed): migration `sapabot_0002_kb` (`sb_kb_docs`, `sb_kb_chunks`, `sb_kb_chunks_fts`, rowless `sb_chunk_vectors` & `sb_vector_deletes`), Markdown chunking + FTS5 trigram search + optional Workers AI/Vectorize RRF hybrid search (`kb/docs.ts`, `kb/vectors.ts`, `kb/semantic.ts`), SSRF-safe web crawler (`kb/crawl.ts`), `catalog.ts`, API routes (`/api/sapabot/kb/*`, `/api/sapabot/catalog/*`), `/app/kb` & `/app/catalog` UI, and `kb-catalog.test.ts`.
- **2026-12-13**: Phase 1 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 62 files / 597 passed): migration `sapabot_0001_core` (`sb_*` core tables + rowless `sb_rate`), encrypted AI settings (`settings.ts`), native-fetch multi-provider LLM client (Anthropic prompt caching + OpenAI-compatible + xAI + failover + tier auto-selector + budget guard + `pricing.ts`), `POST /api/admin/sapabot/ai/test`, `POST /api/sapabot/playground`, `GET /api/sapabot/status`, and `/app/agent` Playground UI.
- **2026-12-13**: Phase 0 built and verified (`bun run check`, `bun run init-project --check`, `bun run test` 61 files / 588 passed). Durable Object classes named `SapabotDb` and `SapabotAgent` (matching `init-project sapabot`).
- **2026-12-13**: Created `usecase/sapabot` branch & worktree from `origin/main` (`f877acd1a`). Completed repository study of `santmun/forja` and reuse audit of sibling `usecase/*` branches. Scoped MVP channels to Telegram, WhatsApp Cloud API, and GOWA (`go-whatsapp-web-multidevice`), with Meta IG/Messenger in Phase 5 (dropped Twilio/ManyChat/Learn Mode). Wrote `AGENTS.project.md`, `docs/sapabot/SPEC.md`, `docs/sapabot/PLAN.md`, and `docs/sapabot/HANDOFF.md`.
