import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseContact, parseNotes } from '@/features/event/contract'
import { bad, idParam, invalidId, staffOrderMissing } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Ubah data pemesan (`name`, `email`, `phone`), or the internal notes alone (`{ notes }`). */
export const PATCH: Handler<Env> = async (c) => {
  const id = idParam(c)
  const orderId = idParam(c, 'orderId')
  if (id === null || orderId === null) return invalidId(c)
  const body = await jsonInput(c)
  const db = database(c.env)
  if (body && 'notes' in body) {
    const notes = parseNotes(body)
    if (notes === null) return bad(c, 'Catatan maks. 2.000 karakter.')
    return await db.eventSetOrderNotes(id, orderId, notes) ? c.json({ saved: true }) : staffOrderMissing(c)
  }
  const input = parseContact(body)
  if (typeof input === 'string') return bad(c, input)
  return await db.eventUpdateBuyer(id, orderId, c.get('user').username, input) ? c.json({ saved: true }) : staffOrderMissing(c)
}
