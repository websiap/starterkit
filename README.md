# Meal Helper

A meal-planning AI agent that runs on Cloudflare. You chat with the agent and it manages your recipes, meal plan, grocery lists and pantry. It can also read recipe photos and text files you upload. A side pane shows every item the agent creates or changes.

Built on [fullstack-hono-react-cf](https://github.com/fadlee/fullstack-hono-react-cf) (accounts, admin, Durable Object SQLite) with the Pi agent harness. This is the `cloudflare` branch; `main` holds the earlier Neon version.

## Stack

- **Worker**: Hono API, server-rendered public site, two React SPAs (`/app` the meal helper, `/admin` user management).
- **`MealHelperDb` Durable Object**: one SQLite database with accounts, sessions and all meal data (`src/server/migrations.ts`).
- **`Chat` Durable Object**: one per user. Holds that user's chat history and runs the Pi agent, whose tools call `MealHelperDb` over RPC. A turn keeps running and is saved even if the browser disconnects.
- **R2** (`FILES`): uploaded recipe photos and text files.
- **Model**: any OpenAI-compatible endpoint (`AI_BASE_URL`, `AI_MODEL`, secret `AI_API_KEY`).
- **Auth**: username and password with cookie sessions, from the starter. The first account becomes admin; admins create the others in `/admin/users`.

## Setup

```sh
bun install
bun run dev   # builds .dev.vars from .dev.vars.example on first run: random AUTH_PEPPER, asks for AI_API_KEY
```

Open the printed URL. Until the first account exists every page except the public site redirects to `/setup`. Data and uploads persist in `.wrangler/state`.

`AI_BASE_URL` and `AI_MODEL` live in `wrangler.jsonc` under `vars`. The model needs tool calling; image input is used to read recipe photos.

## Scripts

| Command | What it does |
|---|---|
| `bun run dev` | Vite dev server with the Worker in workerd |
| `bun run check` | Type-check |
| `bun run test` | Vitest inside workerd (isolated Durable Object storage and R2 per test) |
| `bun run build` | Production build into `dist/` |
| `bun run deploy` | Prompts for any missing secret, builds, runs `wrangler deploy` |
| `bun run auth:recover` | Reset an existing admin's password |

## Deploy

```sh
bunx wrangler login                              # once per machine
bunx wrangler r2 bucket create meal-helper-files # once
bun run deploy
```

`bun run deploy` asks for each missing secret in `secrets.required`. For `AUTH_PEPPER` accept the generated value and back it up (losing it invalidates every password). For `AI_API_KEY` answer `n` and paste your provider key. Open `/setup` right after the first deploy to create the admin.

## Structure

```text
src/server/chat.ts            Chat Durable Object: history, agent run, SSE stream
src/server/db.ts              MealHelperDb Durable Object: one RPC method per operation
src/features/meals/
  contract.ts                 Input types and validation (client and server safe)
  server.ts                   SQL for recipes, plan, groceries, pantry, files (runs inside MealHelperDb)
  tools.ts                    The agent's 22 tools; they call MealHelperDb over RPC
  http.ts                     Small route helpers
  app/                        The /app React UI: Chat.tsx and pane/*
src/routes/api/               Thin REST routes (chat, recipes, meal-plan, grocery-lists, grocery-items, pantry, files)
src/shared/types.ts           Types shared by server and client, including chat events
src/features/auth/            Accounts and sessions (from the starter)
tests/                        Vitest in workerd
```

The starter's conventions still apply: routes stay thin, SQL lives in `features/*/server.ts`, ownership is checked there (another user's row behaves like a missing one), and migrations are append-only. See `docs/` in the starter repo for its layering rules.

## Notes

- **Chat session.** The agent sees the current session: messages since the last gap longer than 6 hours.
- **Reset chat.** The button above the message box (`DELETE /api/chat`) deletes the user's conversation. Recipes, plan, lists, pantry and files are untouched. It is refused while a turn is running.
- **Deleting a user** in `/admin/users` also removes their R2 files and chat history, not just their database rows.
- **Uploads** are images or text up to 10 MB. They are served back through the Worker with `nosniff` and a locked-down CSP.
- **Worker size.** The bundle is about 1.5 MB (310 KB gzipped), within the Free plan limit.
