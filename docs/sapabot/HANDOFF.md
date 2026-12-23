# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where the work stands (2026-12-23)

- **Branch and worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot`.
- **Released**: `sapabot/v0.1.0`, tagged on 2026-12-13 (`32d0cea164`) and pushed. It holds Phases 0-4, 6, and 7. There is no GitHub Release for it. Since the tag the branch only merged the starter; no SapaBot code changed.
- **Current goal**: "Balasan otomatis", fixed replies and menus without AI. The requirements (SPEC section 7) and the plan (PLAN Phase 8) are written as a **draft**. No code or migration exists yet.
- **Not pushed**: the commit with these documents.
- **Checks**: `bun run check` and `bun run test` pass (75 files, 729 passed, 8 skipped).

## Next

1. The user reads SPEC section 7 and answers the three open questions in 7.12: a first message that holds a question, what the budget cap does, and a ticket for an unanswered message without AI.
2. Set the section's status to approved, adjust it to the answers, then start PLAN step 8.1.

## What exists

- One plugin, `src/features/sapabot/`: `agent/` (the `SapabotAgent` Durable Object, AI client, tools), `channels/` (Telegram, WhatsApp Cloud API, GOWA), `conversations.ts`, `kb/`, `catalog.ts`, `automation/` with `jobs.ts`, `campaigns.ts`, `costs.ts`, `app/` and `admin/` pages. Migrations `sapabot_0001` to `sapabot_0004`.
- Project choices in `src/project/`. The roles are `admin` (Pemilik) and `member` (Tim CS); everything outside `/api/admin/` is open to both.

## Good to know

- **Bugs found while reading the code**, present in v0.1.0, not fixed yet. Steps 8.1 and 8.2 fix them, also without the rest of the phase:
  - A message that arrives while the AI is working on an answer is erased: never stored, never answered (`agent.ts`, `processBuffer` saves its old state at the end).
  - Messages in a paused conversation are never stored, so staff who took over do not see them in the Inbox.
  - The owner's email alert never sends: `channels/sender.ts` calls `queueMail`, which no plugin provides. Telegram alerts work.
  - Telegram and WhatsApp deliveries that arrive twice are handled twice.
  - GOWA with `WHATSAPP_WEBHOOK_INCLUDE_OUTGOING=true` reports the bot's own messages, which pause the bot.
- **Also seen, in no plan step**: Meta leaves out `from` for WhatsApp users with a username and a hidden number ([documentation](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids)); `channels/whatsapp.ts` drops their messages.
- **Channels**: Telegram, WhatsApp Cloud API, and GOWA are built. Instagram and Messenger are the optional Phase 5.
- **Local bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) need `CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`; without them, dev and tests use SQLite FTS5 and `setVectorStoreDouble`.
