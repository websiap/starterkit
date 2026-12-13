import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { customerCookie, customerHash } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Public: Keluar. Ends this session and clears the cookie.
export const access = 'public'

export const POST: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitLogout(await customerHash(c))
  customerCookie(c, null)
  return c.json(result)
}
