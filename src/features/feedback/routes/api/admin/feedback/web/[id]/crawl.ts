import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { bad, idParam, invalidId, positiveId, siteMissing } from '@/features/feedback/http'

/** `{ productId }`: "Baca ulang", a new crawl now (a running one starts over). */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return invalidId(c)
  const productId = positiveId((await jsonInput(c))?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const site = await database(c.env).feedbackCrawlWebSite(productId, id)
  return site ? c.json(site) : siteMissing(c)
}
