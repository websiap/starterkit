import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseCreditNote } from '@/features/sales/contract'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const note = await database(c.env).salesCreditNote(id)
  return note ? c.json(note) : c.json({ error: 'Nota kredit tidak ditemukan.' }, 404)
}

/** The whole credit note with its `version`; a stale version answers 409. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseCreditNote(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  if (input.version === undefined) return c.json({ error: 'Versi diperlukan.', field: 'version' }, 400)
  return reply(c, await database(c.env).salesSaveCreditNote(c.get('user').id, input, id))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).salesDeleteCreditNote(id))
}
