import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { idParam } from '@/features/cms/entries/http'
import { mediaResponse } from '@/features/cms/media/http'
import { database } from '@/server/db'

// An image needs no site settings: one Durable Object request less for each.
export const publicSettings = false

// Media a published revision shows through a public image field. Anything else answers 404, like a missing object,
// so a guessed ID neither shows a draft image nor reveals that it exists.
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  const object = id ? await database(c.env).cmsPublicMediaObject(id) : null
  const response = object ? await mediaResponse(c, object, 'public, max-age=300') : null
  return response ?? c.notFound()
}
