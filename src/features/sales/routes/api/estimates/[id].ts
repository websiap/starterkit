import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseEstimate } from '@/features/sales/contract'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const estimate = await database(c.env).salesEstimate(id)
  return estimate ? c.json(estimate) : c.json({ error: 'Penawaran tidak ditemukan.' }, 404)
}

/** The whole estimate with its `version`; a stale version answers 409. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseEstimate(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  if (input.version === undefined) return c.json({ error: 'Versi diperlukan.', field: 'version' }, 400)
  return reply(c, await database(c.env).salesSaveEstimate(c.get('user').id, input, id))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).salesDeleteEstimate(id))
}
