import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseArticle } from '@/features/feedback/contract'
import { bad, helpFailed, idParam, invalid, invalidId, positiveId } from '@/features/feedback/http'

/** `?productId=`: one article with its body, a draft or in a private collection too. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const article = await database(c.env).feedbackArticle(productId, { id }, 'staff', null)
  return article ? c.json(article) : helpFailed(c, 'missing')
}

/** `{ productId, collectionId, title, summary, body, status, aiAllowed }`: saves every field; the slug stays. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseArticle(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const article = await database(c.env).feedbackUpdateArticle(productId, id, parsed.input)
  return 'error' in article ? helpFailed(c, article.error) : c.json(article)
}

/** `?productId=`: deletes the article, its search pieces, and its helpful answers. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const result = await database(c.env).feedbackDeleteArticle(productId, id)
  return 'error' in result ? helpFailed(c, result.error) : c.json(result)
}
