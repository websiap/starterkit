import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseProductCreate, type AdminProduct } from '@/features/feedback/contract'
import { aiReady, invalid } from '@/features/feedback/http'

/** Every product, archived ones included, each with whether its AI is set up. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [products, config] = await Promise.all([db.feedbackProducts(), db.feedbackAiConfig()])
  return c.json(products.map((product): AdminProduct => ({ ...product, ai_ready: aiReady(config, product) })))
}

/** `{ name, slug, color }`: a new product with its default boards. The slug never changes afterwards. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parseProductCreate(await jsonInput(c))
  if ('errors' in parsed) return invalid(c, parsed.errors)
  const product = await database(c.env).feedbackCreateProduct(parsed.input)
  if ('error' in product) return c.json({ error: 'Slug sudah dipakai produk lain.', errors: { slug: 'Slug sudah dipakai produk lain.' } }, 409)
  return c.json(product, 201)
}
