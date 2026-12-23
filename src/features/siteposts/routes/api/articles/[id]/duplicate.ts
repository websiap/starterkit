import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { articleNotFound } from '@/features/siteposts/http'

/** Duplikat: a new draft with the same text and image. Answers `{ id }`. */
export const POST: Handler<Env> = async c => {
  const id = routeId(c)
  const result = id === null ? null : await database(c.env).sitepostsArticleDuplicate(actorOf(c), id)
  if (!result) return articleNotFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result, 201)
}
