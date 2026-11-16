// The Durable Object classes this Worker exports. Each exported name must match a `class_name` in wrangler.jsonc.
// A project renames the class here only, with an alias (`export { Db as MyAppDb }`), set by `bun run init-project`.
// The class stays `Db` in src/server/db.ts and everywhere else, so merges from the starter do not conflict.
export { Db as MealHelperDb } from '@/server/db'
// Per-user chat agent, with its own storage (wrangler.jsonc binding CHAT).
export { Chat } from '@/features/meals/chat'
