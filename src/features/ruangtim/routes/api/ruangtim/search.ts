import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { positiveId } from '../../../contract'
import { SEARCH_LIMITS } from '../../../contract-search'
import { SEARCH_KINDS, type SearchKind } from '../../../search-schema'
import { answer, userIdOf } from '../../../http'

/** `?q=` (words, prefixes match), `kind=`, `room=`, `limit=`: what I may see, best first. */
export const GET: Handler<Env> = async c => {
  const query = (c.req.query('q') ?? '').slice(0, SEARCH_LIMITS.query)
  const kindParam = c.req.query('kind')
  const kind = kindParam && kindParam in SEARCH_KINDS ? kindParam as SearchKind : null
  if (kindParam && !kind) return c.json({ error: 'Jenis tidak valid.' }, 400)
  const limit = Number(c.req.query('limit') ?? SEARCH_LIMITS.page)
  return answer(c, await database(c.env).ruangtimSearch(userIdOf(c), query, kind, positiveId(c.req.query('room')), Number.isInteger(limit) ? limit : SEARCH_LIMITS.page))
}
