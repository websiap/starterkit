# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where things stand

- **Branch & worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot` (branched from `origin/main` at `f877acd1a`). Not pushed yet.
- **Phases 0, 1, & 2 complete & verified**:
  - Phase 0: `SapabotDb` + `SapabotAgent` bindings, `src/project/{config.ts,env.d.ts,installer.json}`, plugin skeleton.
  - Phase 1: migration `sapabot_0001_core`, encrypted AI & bot behavior settings, native-fetch multi-provider LLM client (Anthropic + OpenAI-compatible + xAI + failover + tier selector + budget guard), `ai/test`, `playground`, `/app/agent` Playground UI.
  - Phase 2: migration `sapabot_0002_kb` (`sb_kb_docs`, `sb_kb_chunks`, `sb_kb_chunks_fts`, rowless `sb_chunk_vectors` & `sb_vector_deletes`), Markdown chunking + FTS5 trigram search + optional Workers AI/Vectorize RRF hybrid search (`kb/docs.ts`, `kb/vectors.ts`, `kb/semantic.ts` with `setVectorStoreDouble`), SSRF-safe web crawler (`kb/crawl.ts`), Catalog CRUD (`catalog.ts`), API routes (`/api/sapabot/kb/*`, `/api/sapabot/catalog/*`), `/app/kb` & `/app/catalog` UI, and `kb-catalog.test.ts`.
  - `bun run check`, `bun run init-project --check`, and `bun run test` (63 files, 602 passed, 7 skipped) all pass.

## What is next

- Start **Phase 3** in `docs/sapabot/PLAN.md` (Agent Engine `SapabotAgent`, 7 Tools & MVP Channels: Telegram, WhatsApp Cloud API, GOWA):
  1. Add channel & Cal.com settings (`settings.ts`), `serverApi: { prefix: '/api/webhooks' }` in `plugin.ts`, and conversation/message/lead/ticket/rate DB RPCs.
  2. Implement `SapabotAgent` DO (15s debounce buffer + stranded-alarm rescue, anti-spam guard, Whisper audio transcription, reply chunker, multi-round tool loop).
  3. Implement all 7 tools (`searchKb`, `captureLead`, `scheduleAppointment`/Cal.com + natural date resolver, `handoffHuman` + Telegram/SMTP owner notify, `pauseBot`, `snoozeUser`, `catalogQuery`).
  4. Implement MVP channel adapters (`channels/telegram.ts`, `channels/whatsapp.ts` + signed media proxy, `channels/gowa.ts` with `X-Webhook-Signature-256` anti-replay, `is_from_me` takeover, & device disconnect alerts) + webhook routes + `/admin/channels` page.

## Good to know

- **Channel scope (locked)**:
  - MVP (Phase 3): **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)**.
  - Optional expansion (Phase 5): **Meta Official (Instagram DM & Facebook Messenger)**.
  - Dropped from initial plan: Twilio WhatsApp, ManyChat, Universal Webhook Learn Mode.
- **Settings API**: updating a settings section uses `PUT /api/admin/settings/:section` with `{ changes: { [key]: value } }`.
- **Local dev bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) require remote bindings (`CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`); local dev & tests work cleanly with SQLite FTS5 and `setVectorStoreDouble`.
