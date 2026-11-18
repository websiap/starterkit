import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parsePromo } from '@/features/event/contract'
import { bad, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

const missing = { error: 'Kode promo tidak ditemukan.' }

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const promoId = idParam(c, 'promoId')
  if (id === null || promoId === null) return invalidId(c)
  const input = parsePromo(await jsonInput(c))
  if (typeof input === 'string') return bad(c, input)
  const result = await database(c.env).eventSavePromo(id, input, promoId)
  return result === null ? c.json(missing, 404) : typeof result === 'string' ? bad(c, result) : c.json({ saved: true })
}

/** Only a code no order used; a used one should expire instead. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const promoId = idParam(c, 'promoId')
  if (id === null || promoId === null) return invalidId(c)
  const result = await database(c.env).eventDeletePromo(id, promoId)
  return result === null ? c.json(missing, 404) : typeof result === 'string' ? bad(c, result) : c.json({ deleted: true })
}
