// The Durable Object classes this Worker exports. Each exported name must match a `class_name` in wrangler.jsonc.
// A project renames the class here only, with an alias (`export { Db as MyAppDb }`), set by `bun run init-project`.
// The class stays `Db` in src/server/db.ts and everywhere else, so merges from the starter do not conflict.
export { Db as FeedbackDb } from '@/server/db'
// The AI agent of the feedback plugin: runs one conversation's turns, stores nothing (src/features/feedback/agent/agent.ts).
export { FeedbackAgent } from '@/features/feedback/agent/agent'
