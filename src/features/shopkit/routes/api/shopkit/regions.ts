import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// Public: the checkout's kecamatan search, on the store's own copy of the region data (no outside call).
export const access = 'public'

export const GET: Handler<Env> = async (c) => {
  const districts = await database(c.env).shopkitSearchDistricts((c.req.query('q') ?? '').slice(0, 100))
  // Never cached: browsers would go on finding nothing after the store got its data.
  if (!districts) return c.json({ error: 'Toko ini belum punya daftar kecamatan. Hubungi toko, atau coba lagi nanti.' }, 503, { 'Cache-Control': 'no-store' })
  return c.json(districts, 200, { 'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400' })
}
