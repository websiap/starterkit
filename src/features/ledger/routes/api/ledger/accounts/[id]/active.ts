import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'

/** `{ active, confirm? }`: deactivating an account with a balance needs `confirm: true` (the first try answers 409 with `confirm`). */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  if (typeof body?.active !== 'boolean') return c.json({ error: 'Data tidak valid.' }, 400)
  return reply(c, await database(c.env).ledgerSetAccountActive(id, body.active, body.confirm === true))
}
