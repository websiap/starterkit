// Worker-side in-isolate TTL cache for SebarAyat's public read-only lists (curated verses & reciters).
// Cuts both Durable Object RPC calls and SQLite rows read on repeated public page loads.
// Paired with DO in-memory caching in server.ts (invalidated on every write) and HTTP Cache-Control headers.
import { database } from '@/server/db'
import type { CuratedVerse, Reciter } from './contract'

export const PUBLIC_LIST_TTL_MS = 5 * 60_000
export const PUBLIC_LIST_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=3600'

type Entry<T> = { value: T; expiresAt: number }

let curatedEntry: Entry<CuratedVerse[]> | null = null
let recitersEntry: Entry<Reciter[]> | null = null

export async function getCachedCurated(env: Pick<Cloudflare.Env, 'DB'>): Promise<CuratedVerse[]> {
  const now = Date.now()
  if (curatedEntry && curatedEntry.expiresAt > now) return curatedEntry.value
  const value = await database(env).sebarayatListCurated(true)
  curatedEntry = { value, expiresAt: now + PUBLIC_LIST_TTL_MS }
  return value
}

export async function getCachedReciters(env: Pick<Cloudflare.Env, 'DB'>): Promise<Reciter[]> {
  const now = Date.now()
  if (recitersEntry && recitersEntry.expiresAt > now) return recitersEntry.value
  const value = await database(env).sebarayatListReciters(true)
  recitersEntry = { value, expiresAt: now + PUBLIC_LIST_TTL_MS }
  return value
}

export function invalidateCuratedCache(): void {
  curatedEntry = null
}

export function invalidateRecitersCache(): void {
  recitersEntry = null
}
