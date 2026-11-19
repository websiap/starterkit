import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseCreditApplication } from '@/features/sales/contract'

/** `{ version?, allocations: [{ invoiceId | null, amount }] }`: the whole application of the credit note; an empty list takes it all back. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseCreditApplication(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).salesApplyCredit(id, input.allocations, input.version))
}
