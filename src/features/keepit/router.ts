// The procedures the Karakeep app calls, one file per router in routers/. Thin, like routes: parse with contract.ts,
// call `database(env).keepit...()`, shape the answer. docs/keepit/COMPAT.md lists every procedure and its status
// (compat.test.ts compares).
import { apiKeys } from './routers/apiKeys'
import { bookmarks } from './routers/bookmarks'
import { config } from './routers/config'
import { highlights } from './routers/highlights'
import { subscriptions } from './routers/later'
import { lists } from './routers/lists'
import { prompts } from './routers/prompts'
import { tags } from './routers/tags'
import { users } from './routers/users'
import { router } from './trpc'

export const appRouter = router({ apiKeys, bookmarks, config, highlights, lists, prompts, subscriptions, tags, users })

export type AppRouter = typeof appRouter
