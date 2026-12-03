import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { idParam, invalidId, positiveId, siteMissing } from '@/features/feedback/http'

/** `?productId=`: the site's pages, problems first. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  const pages = await database(c.env).feedbackWebPages(productId, id)
  return pages ? c.json(pages) : siteMissing(c)
}

/** `?productId=`: the site goes with its pages; the AI stops using them at once. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const productId = positiveId(c.req.query('productId'))
  if (id === null || productId === null) return invalidId(c)
  return await database(c.env).feedbackDeleteWebSite(productId, id) ? c.json({ deleted: true }) : siteMissing(c)
}
