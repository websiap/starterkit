import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async c => c.json(await database(c.env).keepitAiStatus())

/** `{ action }`: `start` or `stop` the older bookmarks, or `rebuild` the index of meanings. */
export const POST: Handler<Env> = async c => {
  const action = (await jsonInput(c))?.action
  if (action !== 'start' && action !== 'stop' && action !== 'rebuild') return c.json({ error: 'Permintaan tidak valid.' }, 400)
  const db = database(c.env)
  const status = action === 'rebuild' ? await db.keepitRebuildVectors() : await db.keepitRunBacklog(action === 'start')
  return action !== 'stop' && !status.enabled ? c.json({ error: 'Nyalakan AI di Pengaturan dulu.' }, 400) : c.json(status)
}
