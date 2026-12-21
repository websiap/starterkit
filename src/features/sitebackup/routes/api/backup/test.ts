import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound } from '@/features/sites/http'

/** Uji koneksi: writes, checks, reads, and deletes a test object in the bucket. */
export const POST: Handler<Env> = async c => {
  const result = await database(c.env).sitebackupTest(actorOf(c))
  if (!result) return notFound(c)
  return result.ok ? c.json(result) : c.json({ error: result.error }, 400)
}
