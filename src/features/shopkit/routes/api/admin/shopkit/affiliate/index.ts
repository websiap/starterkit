import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** Apps > Afiliasi / Pelanggan > Afiliasi > Program: settings and latest terms version. */
export const GET: Handler<Env> = async (c) => {
  return c.json(await database(c.env).shopkitAffiliateSettings())
}

export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  if (!body) return invalidRequest(c)
  const result = await database(c.env).shopkitSaveAffiliateSettings(c.get('user').id, body, new URL(c.req.url).origin)
  if (!result) return invalidRequest(c)
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}
