# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where things stand

- **Branch & worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot` (branched from `origin/main` at `f877acd1a`). Preparing initial release `sapabot/v0.1.0`.
- **All planned core & automation phases complete & verified (Phases 0–4, 6, 7)**:
  - Phase 0: `SapabotDb` + `SapabotAgent` bindings, `src/project/*`, plugin skeleton.
  - Phase 1: migration `sapabot_0001_core`, encrypted AI & bot settings, multi-provider LLM + failover + budget guard, `ai/test`, Playground (`/app/agent`).
  - Phase 2: migration `sapabot_0002_kb`, hybrid FTS5 + optional Vectorize KB, web crawler, Catalog CRUD + bulk copy-paste import (`PasteImport`) & TSV export (`CopyTsv`) (`/app/kb`, `/app/catalog`).
  - Phase 3: `SapabotAgent` DO (debounce buffer, anti-spam, Whisper audio, 6-round tool loop, reply chunker), 7 tools, 3 MVP channels (**Telegram**, **WhatsApp Cloud API**, **GOWA**), `/admin/sapabot/channels`.
  - Phase 4: WebSocket realtime updates (`live.ts`, `/api/sapabot/live`, `useLiveInbox.ts`), 2-pane Live Inbox (`/app/inbox`), Niche Packs (`niches.ts`), Leads (`/app/leads` + CSV export), Tickets (`/app/tickets`), upgraded Overview (`/app`).
  - Phase 6: migration `sapabot_0003_automation`, durable job runner via `alarm`, Insights Analyzer (`/app/insights`), Self-Improvement Flywheel Manual/Copilot with configurable WIB nightly schedule (`/app/improvements`), Automated Follow-up, Watchdog, 90-day auto-purge, customer memory + learned lessons.
  - Phase 7: migration `sapabot_0004_campaigns`, segmented Broadcast Campaigns with editable 24h safety cap (`/app/campaigns`, `/l/:code`), Visual Agent Pipeline + tool toggles + global pause in `/app/agent`, Stats & Costs (`/admin/sapabot/costs`).
  - UI/UX Polish: workflow-grouped sidebar (`Menu`, `Agen AI`, `Laporan`, `Pengelolaan`), inline `FormSheet` drawers on `/admin/sapabot/channels` and `/app/agent` (with accurate dirty tracking), Indonesian tool labels, mobile bottom bar, inline Vectorize toggle in `/app/kb`, 3-step setup checklist on `/app`, and labeled cost inputs on `/admin/sapabot/costs`.
  - Verification: `bun run check`, `bun run init-project --check`, `bun run build`, and `bun run test` (**67 files, 619 passed, 7 skipped**) all pass with 0 starter core edits.

## What is next

- Initial release `sapabot/v0.1.0` tagged and pushed.
- Optional future expansions when needed:
  - **Phase 5**: Meta Official (Instagram DM & Facebook Messenger) channel adapter.
  - Optional `/api/control/*` fleet metrics endpoint.

## Good to know

- **Channel scope (locked)**:
  - Implemented: **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)**.
  - Deferred (optional Phase 5): **Meta Official (Instagram DM & Facebook Messenger)**.
- **Local dev bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) require remote bindings (`CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`); local dev & tests work cleanly with SQLite FTS5 and `setVectorStoreDouble`.
