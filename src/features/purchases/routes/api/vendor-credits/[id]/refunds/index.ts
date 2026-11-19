import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseVendorRefund } from '@/features/purchases/contract'

/** `{ date, accountId, amount, reference }`: pays back part of what is left of the vendor credit, from a cash or bank account. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseVendorRefund(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).purchasesAddRefund(c.get('user').id, id, input), 201)
}
