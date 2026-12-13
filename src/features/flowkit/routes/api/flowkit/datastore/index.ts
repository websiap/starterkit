import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parseDatastoreInput } from '@/features/flowkit/contract'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const entries = await database(c.env).flowkitListDatastore(user.id)
  return c.json({ entries })
}

export const PUT: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const input = parseDatastoreInput(await c.req.json().catch(() => null))
  if (!input) return c.json({ error: 'Kunci atau nilai datastore tidak valid.' }, 400)
  const entry = await database(c.env).flowkitSetDatastore(user.id, input.key, input.value)
  return c.json({ entry })
}
