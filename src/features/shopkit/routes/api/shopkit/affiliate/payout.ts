import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { customerHash, invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

// Customer-session endpoint (own session only; staff Login Sebagai Pelanggan refused with 403).
export const access = 'public'

export const PUT: Handler<Env> = async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const hash = await customerHash(c)
  if (!hash) return c.json({ error: 'Masuk ke akunmu dulu.' }, 401)
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const result = await database(c.env).shopkitUpdateAffiliatePayout(hash, body)
  if ('ok' in result) return c.json(result)
  return 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)
}
