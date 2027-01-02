import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { entryNotFound, idParam } from '@/features/cms/entries/http'
import { database } from '@/server/db'

// { url }: where the published entry is live, or null ("Lihat di situs").
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  const address = id ? await database(c.env).cmsEntryAddress(id) : null
  return address ? c.json(address) : entryNotFound(c)
}
