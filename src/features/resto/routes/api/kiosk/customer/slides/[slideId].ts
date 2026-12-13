import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'
import { screenHash } from '@/features/resto/screen-cookie'

export const access = 'public'

/** Serves a promo slide image for a paired customer display screen. */
export const GET: Handler<Env> = async (c) => {
  const p = ids(c, 'slideId')
  if (!p) return badId(c)
  const result = await database(c.env).restoScreenSlideImage(await screenHash(c), p.slideId)
  if ('error' in result) return reply(c, result)
  return new Response(new Uint8Array(result.data), {
    headers: { 'Content-Type': result.mime, 'Cache-Control': 'private, max-age=3600' },
  })
}
