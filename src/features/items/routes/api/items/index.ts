import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseItem } from '@/features/items/contract'

/** Items: `?q=&kind=&status=&sort=&page=&size=`. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).itemsList(new URL(c.req.url).search))

export const POST: Handler<Env> = async (c) => {
  const input = parseItem(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).itemsCreate(input), 201)
}
