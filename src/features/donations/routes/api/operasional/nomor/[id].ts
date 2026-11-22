import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { isCodeAction } from '@/features/donations/contract'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

/** `{ action: 'match', code }` records the message that arrived; `{ action: 'cancel' }` records that none did. */
export const POST: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const input = await jsonInput(c)
  if (!id || !input || !isCodeAction(input.action)) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsActOnCode(c.get('user').id, id, input.action, input.code)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
