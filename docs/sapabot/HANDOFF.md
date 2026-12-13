# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where things stand

- **Branch & worktree ready**: `usecase/sapabot` created from `origin/main` (`f877acd1a`) at `../websiap-starterkit-sapabot`.
- **Docs written** (uncommitted in worktree):
  - `AGENTS.project.md`
  - `docs/sapabot/SPEC.md`
  - `docs/sapabot/PLAN.md`
  - `docs/sapabot/HANDOFF.md`
- **No code written yet**: Phase 0 has not started (`bun install` and `bun run init-project sapabot` have not been run yet).

## What is next

- Start **Phase 0** in `docs/sapabot/PLAN.md`:
  1. Run `bun install` and `bun run init-project sapabot` inside `../websiap-starterkit-sapabot`.
  2. Set up `src/project/config.ts`, `src/durable-objects.ts`, `wrangler.jsonc`, `src/project/env.d.ts`, `src/project/installer.json`, and the skeleton `src/features/sapabot/` plugin.
  3. Verify `bun run check`, `bun run test`, and `bun run init-project --check` pass before starting Phase 1.

## Good to know

- **Reuse before building**: `SPEC.md` §2 maps exact sibling branches to copy patterns & tests from:
  - `origin/usecase/feedback`: `FeedbackAgent` DO, lightweight LLM client (`agent/client.ts`), hybrid FTS5 + optional Vectorize (`vectors.ts`, `semantic.ts`, `search.ts`, `crawl.ts`), AI usage/prices/playground, WebSocket Live Inbox (`live.ts`, `Inbox.tsx`).
  - `origin/usecase/donations`: durable SQLite job queue (`jobs.ts` + `alarm-proof.test.ts`) driven by the plugin's `alarm` hook—avoids needing a `scheduled()` export on `main`.
  - `origin/usecase/mailbox` & `origin/usecase/server-manager`: Telegram bot setup & owner alerts.
  - `origin/usecase/ai-agent-meal-helper`: AI settings schema & R2/image pattern.
  - `origin/usecase/qris-bridge` & `origin/usecase/event`: `serverApi` external webhooks & CSV export.
- **Channel scope (locked)**:
  - MVP (Phase 3): **Telegram**, **WhatsApp Cloud API (Meta)**, and **GOWA (`go-whatsapp-web-multidevice`)**.
  - Optional expansion (Phase 5): **Meta Official (Instagram DM & Facebook Messenger)**.
  - Dropped from initial plan: Twilio WhatsApp, ManyChat, Universal Webhook Learn Mode.
- **Forja reference clone**: temporary reference repo was cloned to the agent scratch directory during research; all features are already documented in `docs/sapabot/SPEC.md`.
- **Local dev bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) require remote bindings (`CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`) to actually run; local dev & tests default cleanly to SQLite FTS5 and a vector store test double.
