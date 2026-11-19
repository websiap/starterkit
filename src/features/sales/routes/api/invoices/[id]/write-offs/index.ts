import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'
import { parseWriteOff } from '@/features/sales/contract'

/** `{ date, accountId | null, amount, memo }`: writes part of the invoice's balance off as a bad debt. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const input = parseWriteOff(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).salesAddWriteOff(c.get('user').id, id, input), 201)
}
