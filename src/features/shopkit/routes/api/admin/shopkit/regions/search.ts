import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Kecamatan matching `q` (three letters or more), with their postal codes; with `all=1`, every level. */
export const GET: Handler<Env> = async (c) => {
  const q = (c.req.query('q') ?? '').slice(0, 100)
  return c.json(c.req.query('all') === '1' ? await database(c.env).shopkitSearchRegions(q) : await database(c.env).shopkitSearchDistricts(q) ?? [])
}
