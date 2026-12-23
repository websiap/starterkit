import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { actorOf, routeId } from '@/features/sites/http'
import { ARTICLE_MESSAGES, parseArticleInput } from '@/features/siteposts/article'
import { articleNotFound } from '@/features/siteposts/http'

export const GET: Handler<Env> = async c => {
  const id = routeId(c)
  const article = id === null ? null : await database(c.env).sitepostsArticle(actorOf(c), id)
  return article ? c.json(article) : articleNotFound(c)
}

/** Simpan: `{ version, title, doc, excerpt, tags, alt }`. 409 when another tab changed the draft, or it was sent. */
export const PUT: Handler<Env> = async c => {
  const id = routeId(c)
  if (id === null) return articleNotFound(c)
  const body = await jsonInput(c)
  const input = parseArticleInput(body)
  if ('error' in input) return c.json(input, 400)
  if (!Number.isSafeInteger(body?.version)) return c.json({ error: ARTICLE_MESSAGES.badInput }, 400)
  const result = await database(c.env).sitepostsArticleSave(actorOf(c), id, body!.version as number, input)
  if (!result) return articleNotFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}

export const DELETE: Handler<Env> = async c => {
  const id = routeId(c)
  const result = id === null ? null : await database(c.env).sitepostsArticleRemove(actorOf(c), id)
  if (!result) return articleNotFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
