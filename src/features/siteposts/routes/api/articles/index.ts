import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf } from '@/features/sites/http'
import { articleNotFound } from '@/features/siteposts/http'

/** Tulisan: every article written here, newest change first, without its text. */
export const GET: Handler<Env> = async c => {
  const list = await database(c.env).sitepostsArticles(actorOf(c))
  return list ? c.json(list) : articleNotFound(c)
}

/** Tulis: an empty draft. Answers `{ id }`. */
export const POST: Handler<Env> = async c => {
  const created = await database(c.env).sitepostsArticleCreate(actorOf(c))
  return created ? c.json(created, 201) : articleNotFound(c)
}
