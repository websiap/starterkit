import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { idParam, invalidId, reply } from '@/features/ledger/http'

/** `{ active }`: deactivated items leave the pickers and stay on old documents. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  if (typeof body?.active !== 'boolean') return c.json({ error: 'Data tidak valid.' }, 400)
  return reply(c, await database(c.env).itemsSetActive(id, body.active))
}
