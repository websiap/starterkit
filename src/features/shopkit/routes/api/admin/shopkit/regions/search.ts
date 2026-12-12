import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Kecamatan matching `q` (three letters or more), with their postal codes. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitSearchDistricts((c.req.query('q') ?? '').slice(0, 100)))
