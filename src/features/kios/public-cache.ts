// A short in-isolate cache of storefront data in the Worker, so repeated visits skip the Durable Object call too.
// Admin writes through this isolate forget it at once; other isolates catch up within TTL.
import type { ProductView, Storefront } from './contract'
import type { ReviewPage } from './review'

const TTL = 30_000
const entries = new Map<string, { at: number; value: unknown }>()

async function publicOf<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = entries.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.value as T
  const value = await load()
  if (entries.size >= 50) entries.clear()
  entries.set(key, { at: Date.now(), value })
  return value
}

export const storefrontOf = (slug: string | null, load: () => Promise<Storefront>) => publicOf(slug ?? '', load)
export const productViewOf = (code: string, load: () => Promise<ProductView>) => publicOf(`p:${code}`, load)

/** The first page of a product's reviews; later pages take any id, so they are not kept. */
export const reviewsOf = (productId: number, before: number | null, load: () => Promise<ReviewPage>) => (before === null ? publicOf(`r:${productId}`, load) : load())

export const forgetStorefront = () => entries.clear()
