import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, enrollToken, notFound, siteId } from '@/features/sites/http'

/** Hubungkan ulang: a new key pair and connection code. The current key works until the connector uses the code. */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  if (id === null) return notFound(c)
  const token = await enrollToken(c)
  const result = await database(c.env).sitesNewCode(actorOf(c), id, token.hash, token.expiresAt)
  return result ? c.json(token.ticket(result.site, result.publicKey)) : notFound(c)
}
