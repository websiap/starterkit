import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseBill } from '@/features/purchases/contract'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const bill = await database(c.env).purchasesBill(id)
  return bill ? c.json(bill) : c.json({ error: 'Tagihan tidak ditemukan.' }, 404)
}

/** The whole bill with its `version`; a stale version answers 409. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseBill(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  if (input.version === undefined) return c.json({ error: 'Versi diperlukan.', field: 'version' }, 400)
  return reply(c, await database(c.env).purchasesSaveBill(c.get('user').id, input, id))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  return reply(c, await database(c.env).purchasesDeleteBill(id))
}
