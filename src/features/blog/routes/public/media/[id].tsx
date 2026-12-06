import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { idParam } from '@/features/blog/contract'
import { mediaResponse } from '@/features/blog/media/http'

/**
 * `/media/:id`: an image that visible content uses, with long cache headers (the bytes of an id never change), or any
 * image for an admin (a draft's preview), never cached. Anything else answers 404, like a missing image, so a guessed
 * id neither shows a draft's image nor reveals that it exists.
 */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c.req.param('id'))
  if (id === null) return c.notFound()
  const db = database(c.env)
  const visible = await db.blogPublicMediaObject(id)
  if (visible) return (await mediaResponse(c, visible, 'public, max-age=31536000, immutable')) ?? c.notFound()
  const { user } = await db.authStatus(sessionToken(c))
  if (!user || user.role !== 'admin' || user.must_change_password) return c.notFound()
  const object = await db.blogAdminMediaObject(id)
  const response = object ? await mediaResponse(c, object, 'private, no-store') : null
  return response ?? c.notFound()
}
