# Meal Helper

A meal-planning AI agent that runs on Cloudflare. You chat with the agent and it manages your recipes, meal plan, grocery lists and pantry. It can also read recipe photos and text files you upload. A side pane shows every item the agent creates or changes.

Built on [fullstack-hono-react-cf](https://github.com/fadlee/fullstack-hono-react-cf) (accounts, admin, Durable Object SQLite) with the Pi agent harness. This is the `cloudflare` branch; `main` holds the earlier Neon version.

## Stack

- **Worker**: Hono API, server-rendered public site, two React SPAs (`/app` the meal helper, `/admin` user management).
- **`MealHelperDb` Durable Object**: one SQLite database with accounts, sessions and all meal data (`src/server/migrations.ts`).
- **`Chat` Durable Object**: one per user. Holds that user's chat history and runs the Pi agent, whose tools call `MealHelperDb` over RPC. A turn keeps running and is saved even if the browser disconnects.
- **R2** (`FILES`): uploaded recipe photos and text files.
- **Model**: any OpenAI-compatible endpoint with tool calling. An admin sets the base URL, API key, model, and limits in **Pengaturan > AI** (`/admin/settings`), no deploy needed. See [AI settings](#ai-settings).
- **Auth**: username and password with cookie sessions, from the starter. The first account becomes admin; admins create the others in `/admin/users`.
- **Settings**: the starter's settings system (`docs/settings/SPEC.md`): options declared in code, values in the database, write-only encrypted secrets.

Coding agents: read [AGENTS.md](AGENTS.md) (`CLAUDE.md` points to it).

## Setup

```sh
bun install
bun run dev   # builds .dev.vars from .dev.vars.example on first run: random AUTH_PEPPER and SETTINGS_KEY
```

Open the printed URL. Until the first account exists every page except the public site redirects to `/setup`. Data and uploads persist in `.wrangler/state`.

The assistant answers only after an admin has entered an API key: sign in, open **Pengaturan > AI**, and fill in the key (the base URL and model start with the defaults in `src/features/ai/settings.ts`). Until then the chat says the AI is not configured. The model needs tool calling; image input is used to read recipe photos.

## Scripts

| Command | What it does |
|---|---|
| `bun run dev` | Vite dev server with the Worker in workerd |
| `bun run check` | Type-check |
| `bun run test` | Vitest inside workerd (isolated Durable Object storage and R2 per test) |
| `bun run build` | Production build into `dist/` |
| `bun run deploy` | Checks the secrets in `secrets.required` (`--generate-missing` for CI), builds, runs `wrangler deploy` |
| `bun run auth:recover` | Reset an existing admin's password |
| `bun run sync-main` | Merge `origin/main` (the starter), then check names, types, and tests (see the starter README) |

CI (`.github/workflows/ci.yml`) runs `install --frozen-lockfile`, `check`, `test`, and `build` on pushes to `main` and `usecase/*` and on pull requests.

## Deploy

```sh
bunx wrangler login                              # once per machine
bunx wrangler r2 bucket create meal-helper-files # once
bun run deploy
```

`bun run deploy` asks for each missing secret in `secrets.required` (`AUTH_PEPPER`, `SETTINGS_KEY`). For `AUTH_PEPPER` accept the generated value and back it up (losing it invalidates every password). `SETTINGS_KEY` encrypts the saved API key: accept the generated value too; if it is ever lost, only the saved key becomes unreadable and an admin enters it again. `bun run deploy --generate-missing` creates `SETTINGS_KEY` without a terminal and without showing it (for CI). Open `/setup` right after the first deploy to create the admin, then enter the AI key in **Pengaturan > AI**.

To keep the key out of the database, set the Worker secret `AI_API_KEY` instead (`bunx wrangler secret put AI_API_KEY`, or in `.dev.vars` locally). When it is set it wins over the saved key, and the form shows it as locked.

## Structure

```text
src/server/chat.ts            Chat Durable Object: history, agent run, SSE stream
src/durable-objects.ts        The exported classes: `Db` as `MealHelperDb`, and `Chat`
src/server/db.ts              Db Durable Object (deployed as MealHelperDb): one RPC method per operation
src/features/ai/
  settings.ts                 The AI settings (base URL, API key, model, limits) shown in /admin/settings
  server.ts                   aiConfig(): reads them inside MealHelperDb and decrypts the key
  contract.ts                 AiConfig type
src/features/settings/        The starter's settings engine (see docs/settings/SPEC.md)
src/features/meals/
  contract.ts                 Input types and validation (client and server safe)
  server.ts                   SQL for recipes, plan, groceries, pantry, files (runs inside MealHelperDb)
  tools.ts                    The agent's 22 tools; they call MealHelperDb over RPC
  http.ts                     Small route helpers
  app/                        The /app React UI: Chat.tsx and pane/*
src/routes/api/               Thin REST routes (chat, recipes, meal-plan, grocery-lists, grocery-items, pantry, files)
src/shared/types.ts           Types shared by server and client, including chat events
src/features/auth/            Accounts and sessions (from the starter)
src/features/backup/          Admin database download (from the starter, see docs/backup/SPEC.md)
src/server/lock.ts            Write lock: MealHelperDb writes wait while a backup runs
tests/                        Vitest in workerd
```

The starter's conventions still apply: routes stay thin, SQL lives in `features/*/server.ts`, ownership is checked there (another user's row behaves like a missing one), and migrations are append-only. See `docs/` in the starter repo for its layering rules.

## AI settings

The connection to the model is not in code or in `wrangler.jsonc`. It is six settings in `src/features/ai/settings.ts`, edited in **Pengaturan > AI**:

| Setting | Default | |
|---|---|---|
| `ai.baseUrl` | `https://ai9.zaduna.my.id/v1` | OpenAI-compatible endpoint without `/chat/completions`. `https://`, or `http://` for a local server. |
| `ai.apiKey` | none | Secret: encrypted in the database with `SETTINGS_KEY`, never sent to the browser. The Worker secret `AI_API_KEY` wins when set. |
| `ai.model` | `cx/gpt-6-luna` | Must support tool calling. |
| `ai.maxTokens` | 16,000 | Longest answer. |
| `ai.contextWindow` | 272,000 | The model's context size, from the provider's documentation. |
| `ai.maxRetries` | 3 | Retries before the stream starts (network errors, 408/409/429, 5xx). |

The `Chat` object has its own SQLite, so it cannot read the settings table. At the start of every turn it calls `MealHelperDb.aiConfig()` over RPC, which reads the settings and decrypts the key inside `MealHelperDb`. A change therefore applies from the next message, with no deploy. Without a key the chat answers "AI belum dikonfigurasi" and never calls the provider. Add another parameter by adding a setting to that file and using it in `Chat.model()` or `Chat.run()`.

## Backup

Admins download `MealHelperDb`'s database as one `.sql` file from `/admin/backup` (from the starter; design in `docs/backup/SPEC.md`). What it does **not** contain: the chat history (the `Chat` objects have their own storage) and the uploaded files in R2 (the `files` table holds their keys only).

Every `MealHelperDb` method that writes runs inside `this.#lock.write(...)` and is listed in `METHOD_KINDS` at the bottom of `src/server/db.ts`; `tests/backup-lock.test.ts` fails for a method that is not listed. During a backup a write waits (at most 10 s, then `503`). That includes the agent's tools, which call `MealHelperDb` over RPC: a tool call made during a backup waits, and in the rare case it waits too long the tool call ends as an error (`isError` in the chat events), like any other failing tool. `aiConfig()` is a read and never waits.

## Notes

- **Chat session.** The agent sees the current session: messages since the last gap longer than 6 hours.
- **Reset chat.** The button above the message box (`DELETE /api/chat`) deletes the user's conversation. Recipes, plan, lists, pantry and files are untouched. It is refused while a turn is running.
- **Deleting a user** in `/admin/users` also removes their R2 files and chat history, not just their database rows.
- **Uploads** are images or text up to 10 MB. They are served back through the Worker with `nosniff` and a locked-down CSP.
- **Worker size.** The bundle is about 1.5 MB (310 KB gzipped), within the Free plan limit.
