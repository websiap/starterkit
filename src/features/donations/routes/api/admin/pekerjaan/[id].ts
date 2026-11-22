import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { jobActionInput } from '@/features/donations/contract'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

/** `{ action: 'retry', ack? }` — re-running an `unknown` job needs the duplicate-risk acknowledgment. */
export const POST: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const input = jobActionInput(await jsonInput(c))
  if (!id || !input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsJobRetry(c.get('user').id, id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsJobCancel(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
