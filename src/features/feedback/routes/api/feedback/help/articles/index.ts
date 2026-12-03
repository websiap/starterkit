import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseArticle } from '@/features/feedback/contract'
import { bad, helpFailed, invalid, positiveId } from '@/features/feedback/http'

/** `{ productId, collectionId, title, summary, body, status, aiAllowed }`: a new article at the end of its collection. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseArticle(body)
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const article = await database(c.env).feedbackCreateArticle(productId, parsed.input)
  return 'error' in article ? helpFailed(c, article.error) : c.json(article, 201)
}

/** `{ productId, collectionId, ids }`: the articles of one collection in their new order (every one exactly once). */
export const PUT: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  const collectionId = positiveId(body?.collectionId)
  const ids = Array.isArray(body?.ids) ? body.ids.map(positiveId) : null
  if (productId === null || collectionId === null || !ids || ids.includes(null)) return bad(c, 'Permintaan tidak valid.')
  const result = await database(c.env).feedbackOrderArticles(productId, collectionId, ids as number[])
  return 'error' in result ? helpFailed(c, result.error) : c.json(result)
}
