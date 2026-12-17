import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** Coba lagi: checks the connection now. The answer says why it failed, if it did. */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const result = id === null ? null : await database(c.env).sitesPing(actorOf(c), id, 'Periksa koneksi')
  return result ? c.json(result) : notFound(c)
}
