# Handoff: SapaBot (`usecase/sapabot`)

Read with `AGENTS.md`, `AGENTS.project.md`, `docs/sapabot/SPEC.md`, and `docs/sapabot/PLAN.md`.

## Where the work stands (2026-12-30)

- **Branch and worktree**: `usecase/sapabot` at `../websiap-starterkit-sapabot`.
- **For 0.1.5, committed here and not pushed** (2026-12-30; ask before pushing or tagging): step 8.14, the reports of WhatsApp Cloud API about messages that did not arrive, and a limit of 15 seconds for answers of the AI and replies of the team. One migration (`sapabot_0012`), so there is no way back to 0.1.4. The branch also holds pull request #43 of the starter (the page Koneksi MCP). The notes of 0.1.5 are written.
- **0.1.4** is released: `sapabot/v0.1.4` on `7bc06abc7f`, tagged on 2026-12-30. The Release workflow passed and uploaded the installer package; no GitHub Release, no deploy, and no try on a real Telegram, WhatsApp, or GOWA account. It holds step 8.13, one commit per fault: Graph API v26.0, reasons of failed sends in plain words, campaigns and follow-ups that failed go out again and are shown. Two migrations (`sapabot_0010`, `sapabot_0011`), so there is no way back to 0.1.3. It also holds pull request #42 of the starter. Pull request #43 came to the branch after the tag, so it is not in 0.1.4.
- **0.1.3** was released before it: `sapabot/v0.1.3` on `3ae52ecc2e`, without a try on a real Telegram, WhatsApp, or GOWA account. It holds everything listed below as "for 0.1.3".
- **Released before it**: `sapabot/v0.1.2`, tagged on 2026-12-24 (`880969eb42`): WhatsApp customers who hide their number (step 8.11a; SPEC section 5), not tried with a real account yet. It also holds steps 8.3 and 8.4, but no page for them. The Release workflow passed and uploaded the installer package. Before it `sapabot/v0.1.1` (`d3aeb1ab87`) and `sapabot/v0.1.0` (`32d0cea164`). None has a GitHub Release.
- **Current goal**: "Balasan otomatis", fixed replies and menus without AI (SPEC section 7, approved by the user on 2026-12-23 with decisions 11 to 13; PLAN Phase 8).
- **For 0.1.3**: public signup is closed for good by `src/project/settings.overrides.ts` (test: `closed-signup.test.ts`). An account reads every conversation and lead; an admin adds staff on `/admin/users`. The notes are in `src/project/release-notes.md`.
- **Also for 0.1.3**: the other commits after `880969eb42` (steps 8.5 to 8.11, one commit per step), and `main` up to `4a828504ab`.
  With them, replies found by keyword, the first-message reply, and menus by number work on all three channels, also without an AI key. Telegram and WhatsApp Cloud API have buttons. Staff manage and try them on the page Balasan Otomatis (`/app/replies`). The Inbox names them. An empty page offers an example per kind of business.
- **Also for 0.1.3**: the fixes of steps 8.11b to 8.11i (2026-12-27 and 28) and the docs commits before them. `origin/usecase/sapabot` is merged up to `a22299414f` (the starter's own fix for links between the areas). 8.11c puts the nightly analysis behind a switch that is off at first; 8.11d counts every AI request and stops background work at the limit; 8.11e repairs the links between `/app` and `/admin` and leaves out what the AI answered in an unusable form; 8.11f keeps the bot to the business's topic, takes Markdown out of its replies, and moves every AI setting to Agen Saya; 8.11g gives sending campaigns, analysis, and decisions about improvements to the Pemilik alone, and Uji Bot a tab of its own, where it searches the knowledge base and the catalog like a real answer; 8.11h makes the search by meaning keep itself up to date, after a test with a real Vectorize index (deleted again; numbers in the PLAN log); 8.11i leaves sending the documents again to the Pemilik. SPEC section 5 has the rules: connecting Telegram, the secret, recurring jobs, the deletion after 90 days; 7.3 and 7.4 the attachments and the words that ask for a person.
- **Last fix for 0.1.3** (2026-12-30): an AI answer, or the daily-limit text, that the channel refuses keeps its reason in `send_error`, so the Inbox shows it like a refused fixed reply.
- **Checks**: `bun run check`, all tests, and `bun run init-project --check` pass on the last commit. The new pages were looked at in a browser at 390 and 1280 px, on a copy with invented failures; for 0.1.5 again, with signed webhooks as Meta documents them.
- **Being tried**: by the user, with their own AI key, on a throwaway installation in `~/.cache/websiap-sapabot-try/` on the computer of that day (built app on port 5184 behind ngrok; `masuk.txt` there holds the sign-in, `COMMIT` the commit it runs, `app-<commit>/` its folder). On 2026-12-28 it was updated to the commit that finished step 8.11i, with the owner's AI key and no bot connected. It has applied `sapabot_0009_ai_usage`: do not edit that migration any more. It has neither 0.1.4 nor 0.1.5. No real Telegram, WhatsApp, or GOWA account has answered so far as this file knows.

## Next

First: release 0.1.5 when the user asks.

Decided on 2026-12-30: a 502 from a GOWA proxy stays "belum pasti", without a button to send again.

Then PLAN step 8.12: try everything with the user's own Telegram, WhatsApp Cloud API, and GOWA accounts (TC-34), and update `installer.json`. Look at the reports that come back for a number without WhatsApp and for a message after 24 hours, and whether `delivered` ever follows `failed`. Look at what Meta answers on Graph API v26.0 for a text, buttons, a list, a voice note, and a `recipient`. WhatsApp Cloud API and GOWA cannot start without those accounts, and send real messages: ask first.

Waiting for the user: corrections to the example texts in `niche-examples.ts`.

## What exists

- One plugin, `src/features/sapabot/`: `agent/` (the `SapabotAgent` Durable Object, AI client, tools), `channels/` (Telegram, WhatsApp Cloud API, GOWA), `conversations.ts`, `kb/`, `catalog.ts`, `automation/` with `jobs.ts`, `campaigns.ts`, `costs.ts`, `app/` and `admin/` pages. Migrations `sapabot_0001` to `sapabot_0011` are released: never edit any of them. `0012` is for 0.1.5.
- **Auto replies**, `auto/`: `contract.ts` (limits, messages, `parseAutoReply`, `normalizeText`), `server.ts` (save, move, switch, delete, `activeEntries` from memory, `countUse`), `decide.ts` (pure: a message, the conversation's `AutoState`, and the entries in; what to send and the next state out), `limits.ts` (`answerWithin`: `decide` plus the limits; its `AutoMemory` is what the agent keeps as `auto`). `preview.ts` is the same for a customer who exists only on the page. Tests in `auto-replies.test.ts`; its `customer()` walks a conversation without a database.
- **The way of a message**: webhook route (for WhatsApp it first looks up the customer by `wa_user_id`), `ingest` in `agent/agent.ts` (one at a time), `sapabotReceive` (stores it, and stores the fixed reply it gets), the send of that reply, or the buffer and its alarm, `sapabotStartTurn`, the AI, `sapabotFinishTurn`, the send. Without AI: `sapabotNoAnswer` in place of the last three. A pressed button comes in as `press` (`option:31`), and `text` is its label. `inbound.test.ts` walks all of it with a stubbed `fetch`: extend that file. Its test "changes nothing … the same as v0.1.1" is the proof for installs without entries: do not change what it expects.
- **Failed sends**: `channels/send-error.ts` (pure): `sendErrorOf` makes the text to keep, `explainSendError` makes the words for staff and says whether the message may have arrived. `trySend` in `channels/sender.ts` is the way to send what no customer waits for; `storeSent` in `conversations.ts` keeps it. `app/SendProblem.tsx` shows it.
- **WhatsApp's reports**: `delivery.ts` (in `Db`): `keepWaId` after a send, `applyWaReports` from the webhook. A new way to send to WhatsApp must keep the id it gets (`sendText`, `sendFixedReply`, and `trySend` return it; `onSent` gives it for each part), or its failures stay unseen.
- **AI costs**: `ai-usage.ts` (in `Db`: records, sums the month) and `agent/ask.ts` (in the Worker: `askAi`, and `BackgroundAi` for work with the limit). A new use of the AI goes through one of them and gets a key in `AI_PURPOSES`.
- **Agen Saya**: a new AI setting is declared `hidden` in `settings.ts`, listed in `agent/settings.ts`, and placed in a section of `app/AgentSettings.tsx`. A new reply of the AI goes through `buildSystemPrompt` and `plainReply`.
- Project choices in `src/project/`. The roles are `admin` (Pemilik) and `member` (Tim CS); everything outside `/api/admin/` is open to both unless the route is wrapped in `ownerOnly` (SPEC section 6, "Roles"; `roles.test.ts` lists them).

## Good to know

- **Updating a live v0.1.0 install** (to v0.1.1): the migration adds two empty columns and one index. Messages waiting in an agent's buffer are stored and answered once. Going back to v0.1.0 afterwards does not work: it refuses a database with a migration it does not know. An AI answer that the deploy itself cuts off was already out of the buffer of v0.1.0, so that one message is not answered.
- **First email alerts**: an install with a mail server and an owner email gets alert emails from v0.1.1 on. v0.1.0 never sent any.
- **An agent is named after `channel_user_id`**: when a customer changes their WhatsApp number, a new agent with an empty memory goes on with the same conversation.
- **An install without an AI key** was silent up to v0.1.2. From v0.1.3 on, a message that nothing answers gets the text of `Pesan saat tidak ada jawaban` and opens a ticket.
- **Agent state**: change it only through `updateState`, whose callback must not wait. Saving a copy read before an `await` is the bug that erased messages.
- **A public try** serves the built app (`vite preview`), never the dev server, with `X_LOCAL_EXPLORER=false X_LOCAL_OBSERVABILITY=false`: otherwise `/cdn-cgi/local/explorer` hands the whole database to anyone, and request traces keep the bot token.
- **Seen, not fixed**:
  - Photos from WhatsApp Cloud API and GOWA cannot be opened in the Inbox; the AI sees no picture at all.
  - WhatsApp Cloud API and GOWA are saved without a check; the page says so.
  - A failure that WhatsApp reports later alerts nobody: staff see it when they open the conversation or Riwayat Kampanye. The list of the Inbox shows no mark, and Kampanye does not refresh by itself.
  - A conversation that began with a hidden number keeps showing `Nomor disembunyikan` when the number shows up later.
  - A message that may have arrived cannot be sent again with the same campaign code, also when the owner knows that it did not arrive: only by hand from the Inbox, or with a new code.
  - A follow-up that the AI could not write three times is only logged: there is no text to show.
  - An AI answer in several parts whose second part is refused reads "Gagal terkirim" as a whole; only WhatsApp's later reports name the part.
  - An AI provider that tells no tokens costs 0 in Biaya AI, and a request that times out is not counted: nobody tells what it cost.
  - Suggested replies in the Inbox do not search the knowledge base or the catalog; Uji Bot does.
  - The page Koneksi MCP (`/app/mcp`, hidden from the menu in `src/project/config.ts`) is named "Ringkasan" by the menu and the header: the starter looks for the name among the menu's entries only.
- **Look at the exit code of `bun run test`**, not only at "passed": Vitest exits 1 on an unhandled rejection. An async function or a `.then` callback that hands on a promise which is refused at once must `return await` it. workerd's own `fetch` with a bad address or header leaves one even inside `try`: give tests a `fetch` of their own.
- **Tests**: `runDurableObjectAlarm` on the agent ends the buffer at once. The agents' storage is not wiped between tests, so each test uses its own user id.
- **Channels**: Telegram, WhatsApp Cloud API, and GOWA are built. Instagram and Messenger are the optional Phase 5.
- **A fake Telegram**: `docs/installer/content/sapabot/contoh-isi.mjs` on `usecase/installer` plays Telegram, GOWA, and the AI for a copy. Before the installer content is made for 0.1.3, its lines 52 and 56 (`botName` and the like, and `sapabot-ai`) must go to `/api/admin/sapabot/agent/settings`: the old routes refuse these keys now. Connecting needs an https address: over local http, send `Host` and `X-Forwarded-Proto: https`.
- **Press the links in browser checks**, do not only open addresses: `/app` and `/admin` are two bundles, and `links.test.ts` knows only this project's plugin. The starter now loads the page also for a router link between them; ours stay plain links.
- **Browser checks** ran on a copy of the worktree with its `.wrangler/state`, on another port, so the local data here has no entries from them.
- **Local data** is new since 2026-12-23: the dev account, two fake conversations, no channel tokens, no AI key.
- **Local bindings**: Workers AI (`env.AI`) and Vectorize (`env.VECTORS`) need `CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev`, and Vectorize also `"remote": true` on its binding in `wrangler.jsonc` (only in a copy, with an index of its own: never the real one) and an index that exists; without them, dev and tests use SQLite FTS5 and `setVectorStoreDouble`.
