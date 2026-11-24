import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, respond } from '@/features/silsilah/http'

/** Pairs of people who may be the same person entered twice (editors). */
export const GET: Handler<Env> = async (c) => {
  const pairs = await database(c.env).silsilahDuplicates(actorOf(c))
  return respond(c, Array.isArray(pairs) ? { pairs } : pairs)
}
