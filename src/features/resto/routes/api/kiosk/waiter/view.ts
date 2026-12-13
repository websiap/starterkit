import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply } from '@/features/resto/http'
import { keepScreenCookie, screenHash, screenSecret } from '@/features/resto/screen-cookie'

export const access = 'public'

/** Live ready orders and occupied tables for a paired waiter kiosk screen. */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const result = await database(c.env).restoScreenWaiterView(await screenHash(c))
  const secret = screenSecret(c)
  if (!('error' in result) && secret) keepScreenCookie(c, secret)
  return reply(c, result)
}
