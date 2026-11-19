import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseRefund } from '@/features/sales/contract'

/** `{ date, accountId, amount, reference }`: pays back part of what is left of the credit note, from a cash or bank account. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseRefund(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).salesAddRefund(c.get('user').id, id, input), 201)
}
