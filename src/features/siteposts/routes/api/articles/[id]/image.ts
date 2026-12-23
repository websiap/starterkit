import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { articleNotFound } from '@/features/siteposts/http'

/** The featured image, for the editor. Its address carries the image's hash, so a browser may keep it. */
export const GET: Handler<Env> = async c => {
  const id = routeId(c)
  const data = id === null ? null : await database(c.env).sitepostsArticleImage(actorOf(c), id)
  if (!data) return articleNotFound(c)
  return c.body(data, 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' })
}

export const DELETE: Handler<Env> = async c => {
  const id = routeId(c)
  const result = id === null ? null : await database(c.env).sitepostsArticleSetImage(actorOf(c), id, null)
  if (!result) return articleNotFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
