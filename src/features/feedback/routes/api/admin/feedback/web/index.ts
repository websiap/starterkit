import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { WEB_LIMITS, parseSiteUrl } from '@/features/feedback/contract'
import { bad, invalid, invalidId, positiveId, productMissing } from '@/features/feedback/http'

/** `?productId=`: the websites the product's AI reads, with their crawl's progress. */
export const GET: Handler<Env> = async (c) => {
  const productId = positiveId(c.req.query('productId'))
  if (productId === null) return invalidId(c)
  const sites = await database(c.env).feedbackWebSites(productId)
  return sites ? c.json(sites) : productMissing(c)
}

/** `{ productId, url }`: a new website; its first crawl starts at once. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const productId = positiveId(body?.productId)
  if (productId === null) return bad(c, 'Pilih produknya.')
  const parsed = parseSiteUrl(body?.url)
  if ('error' in parsed) return invalid(c, { url: parsed.error })
  const site = await database(c.env).feedbackAddWebSite(productId, parsed)
  if ('id' in site) return c.json(site, 201)
  if (site.error === 'missing') return productMissing(c)
  return c.json({ error: site.error === 'limit' ? `Paling banyak ${WEB_LIMITS.sites} situs per produk.` : 'Situs ini sudah ditambahkan.' }, 409)
}
