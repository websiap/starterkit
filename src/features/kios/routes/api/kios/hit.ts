import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { readHit } from '@/features/kios/stat'

// Public: the storefront's view and click beacon (SPEC 13). Nothing about the visitor is stored.
export const access = 'public'

// At most this many hits per client and minute are counted, so one client cannot use up the day's row writes. Kept in
// this isolate's memory only: a stored counter would double what a visit writes.
const LIMIT = 60
const MINUTE = 60_000
let since = 0
const hits = new Map<string, number>()

function limited(key: string, now = Date.now()): boolean {
  if (now - since >= MINUTE || hits.size >= 10_000) { since = now; hits.clear() }
  const n = (hits.get(key) ?? 0) + 1
  hits.set(key, n)
  return n > LIMIT
}

/** `{ kind: 'page' | 'product' | 'block', target }` → 204, also for a target that no longer shows (nobody reads the answer). */
export const POST: Handler<Env> = async (c) => {
  const hit = readHit(await jsonInput(c))
  if (!hit) return c.json({ error: 'Data statistik tidak valid.' }, 400)
  if (limited(clientKey(c))) return c.json({ error: 'Terlalu banyak permintaan.' }, 429)
  await database(c.env).kiosRecordHit(hit)
  return c.body(null, 204)
}
