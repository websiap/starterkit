import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Every tag, for the tag picker and the moderators' tag page. */
export const GET: Handler<Env> = async c => c.json({ items: await database(c.env).urunjawabTags() })
