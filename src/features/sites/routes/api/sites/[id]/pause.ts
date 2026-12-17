import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { actorOf, notFound, siteId } from '@/features/sites/http'

/** Jeda (`{ paused: true }`) and Lanjutkan (`{ paused: false }`). */
export const POST: Handler<Env> = async c => {
  const id = siteId(c)
  const body = await jsonInput(c) as { paused?: unknown } | null
  if (id === null) return notFound(c)
  if (typeof body?.paused !== 'boolean') return c.json({ error: 'Pilih jeda atau lanjutkan.' }, 400)
  const result = await database(c.env).sitesPause(actorOf(c), id, body.paused)
  if (!result) return notFound(c)
  return 'id' in result ? c.json(result) : c.json(result, 409)
}
