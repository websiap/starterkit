# SapaBot: project notes

Rules for this project branch (`usecase/sapabot`). `AGENTS.md` (from `main`) still applies.

## Reading order

1. `docs/sapabot/HANDOFF.md`: where the work stands and what is next.
2. `docs/sapabot/SPEC.md`: what we build, reuse map, data model, and architecture decisions.
3. `docs/sapabot/PLAN.md`: phased implementation checklist and log.

## Rules

- **Reuse before building**: before designing or implementing any piece, check `main` and the sibling `usecase/*` branches listed in `SPEC.md` ("Reuse map") using `git grep <pattern> origin/usecase/<name>`. Import what `main` provides; copy another branch's approach and tests into `src/features/sapabot/` (never import across branches).
- **Attribution**: SapaBot is inspired by [Forja](https://github.com/santmun/forja) (MIT). Any prompt rules or tool descriptions adapted from it carry the MIT notice in a file header comment. Never use Forja's brand name, logos, or Spanish UI copy in the product.
- **Language**: UI text, default bot persona, system prompts, and API error messages are in **Indonesian** (with bot language configurable per workspace). Code, comments, commit messages, and docs are in **English**.
- **Plugin boundary**: one project plugin `src/features/sapabot/`. RPC methods are prefixed `sapabot` (`sapabotListConversations`); tables are prefixed `sb_`; migrations are named `sapabot_NNNN_<what>`. Never edit starter files outside `SHARED_FILES`.
- **Single-tenant deploy**: one Worker deploy serves one business (its channels, KB, catalog, inbox, leads, tickets, campaigns). Staff accounts use starter `auth` (`admin` + `member`); `areas: 'combined'` shows one unified sidebar. Public signup is closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count; only an admin adds staff.
- **Durable Objects**:
  - `Db` (exported as `SapabotDb` in `src/durable-objects.ts`) owns all SQLite tables, WebSocket fan-out for the Live Inbox, and the durable job queue (`sb_jobs`) driven by the plugin's `alarm` hook.
  - `SapabotAgent` (exported in `src/durable-objects.ts`, one instance per `channel:channelUserId`) owns inbound message debouncing/buffering and LLM turn execution. It never reads `Db`'s SQLite directly—it calls `database(env).sapabot*()` RPC methods.
- **Never call the network or LLM inside `Db` `write(...)`**: LLM calls, channel API deliveries, Cal.com calls, and Workers AI/Vectorize calls happen in `SapabotAgent`, route handlers, or outside-the-lock job stages (`ctx.write(...)` per step).
- **Webhooks**: all external channel webhooks live under `serverApi: { prefix: '/api/webhooks' }` so starter session/Origin/JSON middleware skips them; each webhook handler verifies its provider signature/secret (fail-closed: no secret stored means nothing is accepted) before routing to `SapabotAgent`.
- **Encrypted secrets**: LLM API keys, channel tokens/secrets, and Cal.com keys live in starter `settings` (`type: 'secret'`, encrypted with `SETTINGS_KEY`), never in plaintext tables and never returned by APIs. The Telegram token is part of its API addresses: every call goes through `telegramFetch`, which keeps it out of errors. Only `channels/telegram-connection.ts` sets the Telegram token and secret.
- **Hybrid Knowledge Base**: SQLite FTS5 (`sb_kb_chunks_fts`, storing its own text, no `content=`) is always active so local dev and Free-plan deploys work out of the box. Cloudflare Workers AI + Vectorize semantic search is an optional runtime layer with a test double (`setVectorStoreDouble`).
- **Rowless tables**: `sb_chunk_vectors`, `sb_vector_deletes`, and `sb_rate` are listed in `rowlessTables` (derived/ephemeral data left out of backups).
- **WebSockets**: `fetch` and `webSocket*` hooks never write. Every mutation goes through an HTTP route + `write(...)`; `afterWrite` broadcasts lightweight change notifications (conversation/ticket/lead IDs and sequence), never raw secret/message payloads.
- **Foreign keys to `users`**: always `ON DELETE SET NULL` so deleting a staff account never fails.
- **Links between `/app` and `/admin`** are plain `<a href>`, never `<Link>`, `<Navigate>`, or `navigate` (two bundles), and only for the Pemilik (`links.test.ts`).
- **What the AI writes to customers** goes through `buildSystemPrompt` and `plainReply` (`replies/plain.ts`); texts of the owner and the team never through the latter.
- **AI settings** live in Agen Saya (`agent/settings.ts`), `hidden` in Pengaturan.
- **AI costs**: every request to the owner's key goes through `agent/ask.ts` (or `answerTurn`) with a purpose from `AI_PURPOSES`, so that it counts for Biaya AI and the monthly limit. Work that no customer waits for uses `BackgroundAi`.
- **Privacy defaults**: audio notes are transcribed and not stored; of a Telegram photo only its `file_id` is kept. Messages older than 90 days are purged by the nightly job, except in conversations with an open ticket (names, numbers, leads, tickets, and summaries remain).

## Terms (auto replies, SPEC section 7)

| In the UI | In code | Meaning |
|---|---|---|
| Balasan otomatis | auto reply (`auto/`, `sb_auto_*`) | The feature: fixed texts sent without AI |
| Balasan | `kind: 'reply'` | One fixed text |
| Menu, Pilihan | `kind: 'menu'`, option | A fixed text with options; an option opens a reply or a menu, hands over to the AI, or calls a human |
| Sapaan pertama | `is_welcome` | The reply or menu for the first message of a new customer |
| Pesan saat tidak ada jawaban | fallback | What a customer gets when nothing matches and there is no AI |
