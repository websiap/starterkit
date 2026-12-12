import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { screenHash } from '@/features/mizwala/screen-cookie'

export const access = 'public'

/** Paired, waiting for approval (with its code), or new. The TV polls this while it shows a code. */
export const GET: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'no-store')
  return c.json(await database(c.env).mizwalaScreenState(await screenHash(c)))
}
