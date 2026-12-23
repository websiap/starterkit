import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { actorOf, routeId } from '@/features/sites/http'
import { parseSendInput } from '@/features/siteposts/article'
import { articleNotFound } from '@/features/siteposts/http'

/** Kirim and Kirim ulang: `{ sites: [{ site, author, categories, as }], at }` (`SendInput`). Queues one send per site. */
export const POST: Handler<Env> = async c => {
  const id = routeId(c)
  if (id === null) return articleNotFound(c)
  const input = parseSendInput(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const result = await database(c.env).sitepostsSend(actorOf(c), id, input)
  if (!result) return articleNotFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result, 202)
}
