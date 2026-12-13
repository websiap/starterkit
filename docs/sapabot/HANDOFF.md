# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where things stand

- **Branch & worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot` (branched from `origin/main` at `f877acd1a`). Not pushed yet.
- **Phases 0 & 1 complete & verified**:
  - Phase 0: `SapabotDb` + `SapabotAgent` bindings, `src/project/{config.ts,env.d.ts,installer.json}`, plugin skeleton.
  - Phase 1: migration `sapabot_0001_core` (`sb_conversations`, `sb_messages`, `sb_leads`, `sb_tickets`, `sb_catalog`, `sb_ai_prices`, rowless `sb_rate`), full AI + bot behavior `settings.ts` (encrypted secrets), native-fetch multi-provider LLM client (`agent/client.ts`, `agent/provider.ts`, `agent/prompt.ts`, `pricing.ts` — Anthropic prompt caching, OpenAI-compatible, xAI, tier auto-selection, retry + failover, budget guard), API routes (`GET /api/sapabot/status`, `POST /api/admin/sapabot/ai/test`, `POST /api/sapabot/playground`), `/app/agent` Playground UI, and `llm.test.ts`.
  - `bun run check`, `bun run init-project --check`, and `bun run test` (62 files, 597 passed, 7 skipped) all pass.

## What is next

- Start **Phase 2** in `docs/sapabot/PLAN.md` (Hybrid Knowledge Base & Catalog):
  1. Add migration `sapabot_0002_kb` (`sb_kb_docs`, `sb_kb_chunks`, `sb_kb_chunks_fts` FTS5, plus rowless `sb_chunk_vectors` & `sb_vector_deletes`).
  2. Build chunking + FTS5 search (`kb/docs.ts`, `kb/search.ts`), optional Workers AI + Vectorize layer (`kb/vectors.ts`, `kb/semantic.ts` with `setVectorStoreDouble` & `fuseRanked`), and web crawler (`kb/crawl.ts`).
  3. Build CRUD API & UI for `/app/kb` and `/app/catalog`, plus unit/integration tests.

## Good to know

- **Channel scope (locked)**:
  - MVP (Phase 3): **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)**.
  - Optional expansion (Phase 5): **Meta Official (Instagram DM & Facebook Messenger)**.
  - Dropped from initial plan: Twilio WhatsApp, ManyChat, Universal Webhook Learn Mode.
- **Reuse references**:
  - `origin/usecase/feedback`: hybrid FTS5 + Vectorize (`vectors.ts`, `semantic.ts`, `search.ts`, `crawl.ts`), WebSocket Live Inbox (`live.ts`, `Inbox.tsx`), AI usage/prices (`admin/AiPage.tsx`).
  - `origin/usecase/donations`: durable SQLite job queue (`jobs.ts` + `alarm-proof.test.ts`) via `alarm`.
  - `origin/usecase/mailbox` & `origin/usecase/server-manager`: Telegram bot setup & owner alerts.
  - `origin/usecase/qris-bridge` & `origin/usecase/event`: `serverApi` external webhooks & CSV export.
- **Local dev bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) require remote bindings (`CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`); local dev & tests work cleanly with SQLite FTS5 and a vector store test double.
