import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseAdjustment } from '@/features/inventory/contract'
import { idParam, invalidId, reply } from '@/features/ledger/http'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const adjustment = await database(c.env).inventoryAdjustment(id)
  return adjustment ? c.json(adjustment) : c.json({ error: 'Penyesuaian tidak ditemukan.' }, 404)
}

/** Saves the form with the `version` it was loaded with; a stale one answers 409. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseAdjustment(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  if (input.version === undefined) return c.json({ error: 'Versi wajib diisi.', field: 'version' }, 400)
  return reply(c, await database(c.env).inventorySaveAdjustment(c.get('user').id, input, id))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).inventoryDeleteAdjustment(id))
}
