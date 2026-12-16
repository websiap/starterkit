import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { CHECKOUT_LIMITS } from '@/features/kios/order'

const missing = { error: 'Pesanan tidak ditemukan.' }

/** An order's detail with its timeline. */
export const GET: Handler<Env> = async (c) => {
  const order = await database(c.env).kiosOrderDetail(c.req.param('number') ?? '')
  return order ? c.json(order) : c.json(missing, 404)
}

/** `{ note }`: the creator's note on the order. */
export const PATCH: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  const note = typeof input?.note === 'string' ? input.note.replace(/\r\n?/g, '\n').trim() : null
  if (note === null) return c.json({ error: 'Catatan tidak valid.' }, 400)
  if (note.length > CHECKOUT_LIMITS.note) return c.json({ error: 'Catatan maksimal 2.000 karakter.' }, 422)
  const order = await database(c.env).kiosSaveOrderNote(c.req.param('number') ?? '', note)
  return order ? c.json(order) : c.json(missing, 404)
}
