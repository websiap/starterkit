import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { reply } from '@/features/resto/http'
import { screenHash } from '@/features/resto/screen-cookie'

export const access = 'public'

/** Interactive tap from a paired kitchen display screen: moves a card's lines to IN_PREP or READY. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  return reply(c, await database(c.env).restoScreenAdvance(await screenHash(c), input))
}
