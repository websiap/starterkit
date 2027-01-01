import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { migrationResponse } from '@/features/cms/migrations/http'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cmsListMigrations())

// The body is the migration document. Saves it as the first draft; nothing changes until activation.
export const POST = changesPages(async (c) => {
  const body: unknown = await c.req.json().catch(() => undefined)
  if (body === undefined) return c.json({ error: 'Berkas bukan JSON yang valid.' }, 400)
  return migrationResponse(c, await database(c.env).cmsCreateMigration(body, c.get('user').id), 201)
})
