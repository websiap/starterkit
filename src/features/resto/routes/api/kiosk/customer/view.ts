import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply } from '@/features/resto/http'
import { keepScreenCookie, screenHash, screenSecret } from '@/features/resto/screen-cookie'

export const access = 'public'

/** Live config, slides, and active bill for a paired customer display screen. */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  const result = await database(c.env).restoScreenCustomerView(await screenHash(c))
  const secret = screenSecret(c)
  if (!('error' in result) && secret) keepScreenCookie(c, secret)
  return reply(c, result)
}
