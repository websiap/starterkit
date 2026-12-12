import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { notFound } from '@/features/shopkit/http'
import { database } from '@/server/db'

/** One kecamatan with its full name and postal codes. */
export const GET: Handler<Env> = async (c) => {
  const code = c.req.param('code')
  const district = code && /^\d{2}\.\d{2}\.\d{2}$/.test(code) ? await database(c.env).shopkitGetDistrict(code) : null
  return district ? c.json(district) : notFound(c, 'Kecamatan')
}
