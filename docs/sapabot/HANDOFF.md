# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where the work stands (2026-12-23)

- **Branch and worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot`.
- **Released**: `sapabot/v0.1.1`, tagged on 2026-12-23 (`d3aeb1ab87`): the bug fixes of steps 8.1 and 8.2. The Release workflow passed and uploaded the installer package. Before it `sapabot/v0.1.0` (`32d0cea164`), which runs on live installs. Neither has a GitHub Release.
- **Current goal**: "Balasan otomatis", fixed replies and menus without AI (SPEC section 7, approved by the user on 2026-12-23 with decisions 11 to 13; PLAN Phase 8).
- **Done, not pushed, not released**: step 8.3, one commit: the tables, the API, and the decision code of auto replies. Real messages do not use them yet, and there is no page. Do not release this step alone.
- **Checks**: `bun run check`, all tests, and `bun run init-project --check` pass.

## Next

When the user says go: PLAN step 8.4 (single replies, live). First action: keep an `AutoState` in the agent's state, pass it to `sapabotReceive`, and call `decide` there with `activeEntries(sql)`. The step lists what 8.3 leaves to it.

## What exists

- One plugin, `src/features/sapabot/`: `agent/` (the `SapabotAgent` Durable Object, AI client, tools), `channels/` (Telegram, WhatsApp Cloud API, GOWA), `conversations.ts`, `kb/`, `catalog.ts`, `automation/` with `jobs.ts`, `campaigns.ts`, `costs.ts`, `app/` and `admin/` pages. Migrations `sapabot_0001` to `sapabot_0006`; those up to `0005` are released: never edit them.
- **Auto replies**, `auto/`: `contract.ts` (limits, messages, `parseAutoReply`, `normalizeText`), `server.ts` (save, move, switch, delete, `activeEntries` from memory, `countUse`), `decide.ts` (pure: a message, the conversation's `AutoState`, and the entries in; what to send and the next state out). Tests in `auto-replies.test.ts`; its `customer()` walks a conversation without a database.
- **The way of a message**: webhook route, `ingest` in `agent/agent.ts` (one at a time), `sapabotReceive` (stores it and decides), the buffer and its alarm, `sapabotStartTurn`, the AI, `sapabotFinishTurn`, the send. `inbound.test.ts` walks all of it with a stubbed `fetch`: extend that file for steps 8.4 and 8.5.
- Project choices in `src/project/`. The roles are `admin` (Pemilik) and `member` (Tim CS); everything outside `/api/admin/` is open to both.

## Good to know

- **Updating a live v0.1.0 install**: the migration adds two empty columns and one index. Messages waiting in an agent's buffer are stored and answered once. Going back to v0.1.0 afterwards does not work: it refuses a database with a migration it does not know. An AI answer that the deploy itself cuts off was already out of the buffer of v0.1.0, so that one message is not answered.
- **First email alerts**: an install with a mail server and an owner email gets alert emails from v0.1.1 on. v0.1.0 never sent any.
- **Agent state**: change it only through `updateState`, whose callback must not wait. Saving a copy read before an `await` is the bug that erased messages.
- **Seen, not fixed**:
  - Meta leaves out `from` for WhatsApp users with a username and a hidden number ([documentation](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids)); `channels/whatsapp.ts` drops their messages. In no plan step.
  - The Inbox scrolls sideways on a phone (in step 8.10).
  - An AI answer that a pause holds back is not stored, so its cost is missing from the cost report.
- **Tests**: `runDurableObjectAlarm` on the agent ends the buffer at once. The agents' storage is not wiped between tests, so each test uses its own user id.
- **Channels**: Telegram, WhatsApp Cloud API, and GOWA are built. Instagram and Messenger are the optional Phase 5.
- **Local data** is new since 2026-12-23: the dev account, two fake conversations, no channel tokens, no AI key.
- **Local bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) need `CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`; without them, dev and tests use SQLite FTS5 and `setVectorStoreDouble`.
