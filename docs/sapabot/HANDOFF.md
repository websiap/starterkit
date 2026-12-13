# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where things stand

- **Branch & worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot` (branched from `origin/main` at `f877acd1a`). Not pushed yet.
- **Completed & verified (Phases 0–4 and Phase 6)**:
  - Phase 0: `SapabotDb` + `SapabotAgent` bindings, `src/project/*`, plugin skeleton.
  - Phase 1: migration `sapabot_0001_core`, encrypted AI & bot settings, multi-provider LLM + failover + budget guard, `ai/test`, Playground (`/app/agent`).
  - Phase 2: migration `sapabot_0002_kb`, hybrid FTS5 + optional Vectorize KB, web crawler, Catalog CRUD (`/app/kb`, `/app/catalog`).
  - Phase 3: `SapabotAgent` DO (debounce buffer, anti-spam, Whisper audio, 6-round tool loop, reply chunker), 7 tools, 3 MVP channels (**Telegram**, **WhatsApp Cloud API**, **GOWA**), `/admin/sapabot/channels`.
  - Phase 4: WebSocket realtime updates (`live.ts`, `/api/sapabot/live`, `useLiveInbox.ts`), 2-pane Live Inbox (`/app/inbox`), Niche Packs (`niches.ts`), Leads (`/app/leads` + CSV export), Tickets (`/app/tickets`), upgraded Overview (`/app`).
  - Phase 6: migration `sapabot_0003_automation`, durable job runner via `alarm` (`jobs.ts`, `automation/runner.ts`), Insights Analyzer (`/app/insights`), Self-Improvement Flywheel Manual/Copilot (`/app/improvements`), Automated Follow-up, Watchdog, 90-day auto-purge, customer memory + learned lessons injected into `SapabotAgent`, and `automation.test.ts`.
  - `bun run check`, `bun run init-project --check`, and `bun run test` (66 files, 616 passed, 7 skipped) all pass.

## What is next

- **Phase 7**: Broadcast Campaigns & Segments (`/app/campaigns`), Visual Agent Pipeline Canvas in `/app/agent`, `/admin/costs` (token usage + model price overrides + monthly budget), optional `/api/control/*` Bearer API, and `bun run build` verification.
- **Phase 5** (optional, deferred): Meta Official (Instagram DM & Facebook Messenger) channel adapter.

## Good to know

- **Channel scope (locked)**:
  - MVP (DONE): **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)**.
  - Optional expansion (Phase 5): **Meta Official (Instagram DM & Facebook Messenger)**.
- **RPC serialization**: keep plugin RPC return/parameter types free of `Record<string, unknown>` (use explicit fields) so `RpcOf<typeof plugin>` stays cleanly typed.
- **Local dev bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) require remote bindings (`CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`); local dev & tests work cleanly with SQLite FTS5 and `setVectorStoreDouble`.
