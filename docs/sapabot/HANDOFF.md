# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where things stand

- **Branch & worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot` (branched from `origin/main` at `f877acd1a`). Not pushed yet.
- **MVP Core Complete (Phases 0–4 verified)**:
  - Phase 0: `SapabotDb` + `SapabotAgent` bindings, `src/project/*`, plugin skeleton.
  - Phase 1: migration `sapabot_0001_core`, encrypted AI & bot settings, multi-provider LLM + failover + budget guard, `ai/test`, Playground (`/app/agent`).
  - Phase 2: migration `sapabot_0002_kb`, hybrid FTS5 + optional Vectorize KB, web crawler, Catalog CRUD (`/app/kb`, `/app/catalog`).
  - Phase 3: `SapabotAgent` DO (debounce buffer, anti-spam, Whisper audio, 6-round tool loop, reply chunker), 7 tools, 3 MVP channels (**Telegram**, **WhatsApp Cloud API**, **GOWA**), `/admin/sapabot/channels`.
  - Phase 4: WebSocket realtime updates (`live.ts`, `/api/sapabot/live`, `useLiveInbox.ts`), 2-pane Live Inbox (`/app/inbox` with human reply/pause/resume + AI Co-pilot suggest reply), Niche Packs (`niches.ts`), Leads (`/app/leads` + formula-safe CSV export), Tickets (`/app/tickets`), upgraded Overview (`/app`), and `inbox-crm.test.ts`.
  - `bun run check`, `bun run init-project --check`, and `bun run test` (65 files, 612 passed, 7 skipped) all pass.

## What is next

- Either run a **manual browser QA pass** on the full MVP (Phases 0–4) or continue to:
  - **Phase 5** (optional): Meta Official (Instagram DM & Facebook Messenger) channel adapter.
  - **Phase 6**: Durable Jobs via `alarm`, Insights Analyzer, Self-Improvement Flywheel (Manual/Copilot), Automated Follow-up, Watchdog, and 90-day Message Auto-Purge.
  - **Phase 7**: Broadcast Campaigns, Visual Agent Canvas, `/admin/costs`, and optional Control-Plane API.

## Good to know

- **Channel scope (locked)**:
  - MVP (DONE): **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)**.
  - Optional expansion (Phase 5): **Meta Official (Instagram DM & Facebook Messenger)**.
- **Users table**: starter `users` uses `display_name` (not `profile_name`) and `username`.
- **Local dev bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) require remote bindings (`CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`); local dev & tests work cleanly with SQLite FTS5 and `setVectorStoreDouble`.
