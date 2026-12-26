import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Apps > Google Merchant: the settings, how many items the feed holds, and what is left out and why. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitFeed(new URL(c.req.url).origin))

/** `{ on, verification }`. 422 with `errors` by field. */
export const PUT: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitSaveFeed(c.get('user').id, await jsonInput(c))
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}
