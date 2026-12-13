import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Serves a slide image for preview in outlet settings. */
export const GET: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId', 'slideId')
  if (!p) return badId(c)
  const result = await database(c.env).restoOutletSlideImage(c.get('user').id, p.outletId, p.slideId)
  if ('error' in result) return reply(c, result)
  return new Response(new Uint8Array(result.data), {
    headers: { 'Content-Type': result.mime, 'Cache-Control': 'private, max-age=3600' },
  })
}

/** Moves a slide left (`prev`) or right (`next`). */
export const PATCH: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId', 'slideId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoMoveDisplaySlide(c.get('user').id, p.outletId, p.slideId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}

/** Deletes a slide image. */
export const DELETE: Handler<Env> = async (c) => {
  const p = ids(c, 'outletId', 'slideId')
  return p ? reply(c, await database(c.env).restoDeleteDisplaySlide(c.get('user').id, p.outletId, p.slideId)) : badId(c)
}
