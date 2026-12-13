# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where things stand

- **Branch & worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot` (branched from `origin/main` at `f877acd1a`). Not pushed yet.
- **Phases 0, 1, 2, & 3 complete & verified**:
  - Phase 0: `SapabotDb` + `SapabotAgent` bindings, `src/project/*`, plugin skeleton.
  - Phase 1: migration `sapabot_0001_core`, encrypted AI & bot behavior settings, multi-provider LLM client + failover + budget guard, `ai/test`, `playground`, `/app/agent`.
  - Phase 2: migration `sapabot_0002_kb`, hybrid FTS5 + optional Vectorize KB, web crawler, Catalog CRUD, `/app/kb`, `/app/catalog`.
  - Phase 3: `SapabotAgent` DO (debounce buffer + stranded-alarm rescue + anti-spam + Whisper audio + 6-round tool loop + reply chunker), 7 agent tools (`searchKb`, `catalogQuery`, `captureLead`, `scheduleAppointment`/Cal.com + ID/EN natural date resolver, `handoffHuman` + Telegram/SMTP owner notify, `pauseBot`, `snoozeUser`), 3 MVP channel adapters (**Telegram**, **WhatsApp Cloud API**, **GOWA** with anti-replay HMAC, request-id dedupe, `is_from_me` takeover, & device disconnect alerts), `serverApi: { prefix: '/api/webhooks' }`, `/admin/sapabot/channels` UI, and `channels-agent.test.ts`.
  - `bun run check`, `bun run init-project --check`, and `bun run test` (64 files, 609 passed, 7 skipped) all pass.

## What is next

- Start **Phase 4** in `docs/sapabot/PLAN.md` (Realtime Live Inbox, Leads, Tickets & Overview):
  1. WebSocket live updates (`live.ts`, `fetch` + `webSocket*` + `afterWrite` hooks in `plugin.ts`, adapted from `usecase/feedback`).
  2. Live Inbox (`/app/inbox`): 2-pane realtime view, filters (`Semua`, `Perlu manusia`, `Dijeda`, per kanal), search, tool-call chips, human reply (auto-pause 1h), 1-click "Kembalikan ke bot" (+ optional context note), AI Co-pilot "Sarankan balasan".
  3. Niche Packs (`niches/`): `umum`, `kuliner`, `klinik`, `properti`, `jasa`.
  4. Leads (`/app/leads` + CSV export), Tickets (`/app/tickets`), and Overview (`/app` with KPI `StatCard`s & bot health banner).

## Good to know

- **Channel scope (locked)**:
  - MVP (Phase 3 — DONE): **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)**.
  - Optional expansion (Phase 5): **Meta Official (Instagram DM & Facebook Messenger)**.
- **Settings API**: updating a settings section uses `PUT /api/admin/settings/:section` with `{ changes: { [key]: value } }`.
- **Local dev bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) require remote bindings (`CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`); local dev & tests work cleanly with SQLite FTS5 and `setVectorStoreDouble`.
