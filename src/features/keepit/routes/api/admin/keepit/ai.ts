import type { Handler } from 'hono'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async c => c.json(await database(c.env).keepitAiStatus())

/** `{ run }`: starts or stops the older bookmarks. */
export const POST: Handler<Env> = async c => {
  const run = (await jsonInput(c))?.run
  if (typeof run !== 'boolean') return c.json({ error: 'Permintaan tidak valid.' }, 400)
  const status = await database(c.env).keepitRunBacklog(run)
  return run && !status.enabled ? c.json({ error: 'Nyalakan AI di Pengaturan dulu.' }, 400) : c.json(status)
}
