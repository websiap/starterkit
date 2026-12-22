// The Karakeep app as a caller: a Bearer API key instead of a session. For every route under the plugin's serverApi prefix.
import type { Context } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The account behind the request's API key and the key's id, or null without a valid one. */
export async function appCaller(c: Context<Env>) {
  const key = /^Bearer (\S+)$/i.exec(c.req.header('Authorization') ?? '')?.[1]
  const found = key ? await database(c.env).keepitKeyUser(key) : null
  // Not worth failing the request for: during a backup, say, the next one tries again.
  if (found?.stale) await database(c.env).keepitTouchKey(found.apiKeyId).catch(() => null)
  return found
}
