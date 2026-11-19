import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { ACCESS_ITEM_TYPES, parseItemAccessChange, type AccessItem } from '../../../../../contract-access'
import { answer, idParam, userIdOf } from '../../../../../http'

const itemOf = (type: string | undefined, id: number | null) =>
  id && (ACCESS_ITEM_TYPES as readonly string[]).includes(type ?? '') ? { type: type as AccessItem, id } : null

/** Who has which role on the item (card, post, event, checkin, doc), and what I may change. */
export const GET: Handler<Env> = async c => {
  const item = itemOf(c.req.param('type'), idParam(c))
  if (!item) return c.json({ error: 'Tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimItemAccess(userIdOf(c), item.type, item.id))
}

/** `{ userId, role }` (role null: back to their room role). */
export const PUT: Handler<Env> = async c => {
  const item = itemOf(c.req.param('type'), idParam(c))
  if (!item) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const change = parseItemAccessChange(await jsonInput(c))
  if ('error' in change) return answer(c, change)
  return answer(c, await database(c.env).ruangtimSetItemAccess(userIdOf(c), item.type, item.id, change.userId, change.role))
}
