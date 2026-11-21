import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { staffInput } from '@/features/donations/contract'

// Gives or takes an account's CS capability: `{ cs, canMarkPaid }`.
export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const input = staffInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsSetStaff(c.get('user').id, id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
