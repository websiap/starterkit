// A short in-isolate cache of storefront data in the Worker, so repeated visits skip the Durable Object call too.
// Admin writes through this isolate forget it at once; other isolates catch up within TTL.
import type { Storefront } from './contract'

const TTL = 30_000
const entries = new Map<string, { at: number; value: Storefront | null }>()

export async function storefrontOf(slug: string | null, load: () => Promise<Storefront | null>): Promise<Storefront | null> {
  const key = slug ?? ''
  const hit = entries.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.value
  const value = await load()
  if (entries.size >= 50) entries.clear()
  entries.set(key, { at: Date.now(), value })
  return value
}

export const forgetStorefront = () => entries.clear()
