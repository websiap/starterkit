import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { reply } from '@/features/resto/http'
import { screenHash } from '@/features/resto/screen-cookie'

export const access = 'public'

/** Releases an occupied table from a paired waiter kiosk screen (`{ tableId }`). */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  return reply(c, await database(c.env).restoScreenWaiterReleaseTable(await screenHash(c), input))
}
