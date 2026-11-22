import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { clientKey, jsonInput } from '@/features/auth/http'
import { codeRequestInput } from '@/features/donations/contract'

// The member's reverse-verification codes (DESIGN §2): what is waiting, a new one, or cancelling stale ones.
export const GET: Handler<Env> = async (c) => {
  const codes = await database(c.env).donationsMyCodes(c.get('user').id)
  if ('error' in codes) return c.json({ error: codes.error }, codes.status)
  return c.json({ codes })
}

/** `{ purpose: 'verify' }` or `{ purpose: 'change', number, password }`; answers with the code and the wa.me link once. */
export const POST: Handler<Env> = async (c) => {
  const input = codeRequestInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Permintaan tidak valid.' }, 400)
  const result = await database(c.env).donationsRequestCode(c.get('user').id, input, clientKey(c))
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsCancelMyCodes(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ success: true })
}
