import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseVendorCreditApplication } from '@/features/purchases/contract'

/** `{ version?, allocations: [{ billId | null, amount }] }`: the whole application of the vendor credit; an empty list takes it all back. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseVendorCreditApplication(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).purchasesApplyCredit(id, input.allocations, input.version))
}
