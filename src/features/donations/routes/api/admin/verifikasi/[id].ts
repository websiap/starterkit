import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { isVerificationAction } from '@/features/donations/contract'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

export const GET: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  if (!id) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsVerification(c.get('user').id, id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ verification: result })
}

/** `{ action: approve | reject | ban | revoke | unban, reason }`; every action but approve needs a reason. */
export const POST: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const input = await jsonInput(c)
  if (!id || !input || !isVerificationAction(input.action) || (input.reason !== undefined && typeof input.reason !== 'string')) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).donationsDecideVerification(c.get('user').id, id, input.action, typeof input.reason === 'string' ? input.reason : '')
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ verification: result })
}
