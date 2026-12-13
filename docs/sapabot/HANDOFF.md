# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where things stand

- **Branch & worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot` (branched from `origin/main` at `f877acd1a`). Not pushed yet.
- **Phase 0 complete & verified**:
  - `bun run init-project sapabot` ran cleanly (`SapabotDb` + `SapabotAgent` in `src/durable-objects.ts` and `wrangler.jsonc`, optional `AI` and `VECTORS` bindings).
  - `src/project/{config.ts,env.d.ts,installer.json}` configured (`appName: 'SapaBot'`, `areas: 'combined'`, `disabled: ['home', 'notes']`).
  - Skeleton plugin `src/features/sapabot/` created (`plugin.ts`, `client.ts`, `contract.ts`, `server.ts`, `settings.ts`, `agent/agent.ts`, `app/Overview.tsx`, public `/`, `/app`, `/admin` routes, and `sapabot.test.ts`).
  - `bun run check`, `bun run init-project --check`, and `bun run test` (61 files, 588 passed, 7 skipped for disabled starter plugins) all pass.

## What is next

- Start **Phase 1** in `docs/sapabot/PLAN.md` (Core Data, Settings, LLM Client & Playground):
  1. Add migration `sapabot_0001_core` (`sb_conversations`, `sb_messages`, `sb_leads`, `sb_tickets`, `sb_catalog`, `sb_ai_prices`, `sb_rate`).
  2. Expand `src/features/sapabot/settings.ts` with AI provider settings (Anthropic / OpenAI-compatible / xAI + encrypted API key + optional AI Gateway + monthly budget) and bot behavior controls.
  3. Build multi-provider LLM client (`agent/client.ts`, `agent/provider.ts`, `pricing.ts`) with tier auto-selection, retry + failover, budget guard, and connection test endpoint.
  4. Build Playground ("Uji bot") in `/app/agent` and unit/integration tests.

## Good to know

- **Channel scope (locked)**:
  - MVP (Phase 3): **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)**.
  - Optional expansion (Phase 5): **Meta Official (Instagram DM & Facebook Messenger)**.
  - Dropped from initial plan: Twilio WhatsApp, ManyChat, Universal Webhook Learn Mode.
- **Reuse references**:
  - `origin/usecase/feedback`: `FeedbackAgent` DO, `agent/client.ts`, hybrid FTS5 + Vectorize (`vectors.ts`, `semantic.ts`, `search.ts`, `crawl.ts`), AI usage/prices/playground (`admin/AiPage.tsx`, `AiPlayground.tsx`), WebSocket Live Inbox (`live.ts`, `Inbox.tsx`).
  - `origin/usecase/donations`: durable SQLite job queue (`jobs.ts` + `alarm-proof.test.ts`) via `alarm`.
  - `origin/usecase/mailbox` & `origin/usecase/server-manager`: Telegram bot setup & owner alerts.
  - `origin/usecase/ai-agent-meal-helper`: AI settings schema & R2/image pattern.
  - `origin/usecase/qris-bridge` & `origin/usecase/event`: `serverApi` external webhooks & CSV export.
- **Local dev bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) require remote bindings (`CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`); local dev & tests work cleanly with SQLite FTS5 and a vector store test double.
