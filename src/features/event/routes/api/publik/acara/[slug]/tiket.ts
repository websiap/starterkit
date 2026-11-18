import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { canPreview } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** `?tanggal=ID`: what a buyer can book on that date, by category; `&promo=KODE` opens the tickets a code unlocks. */
export const GET: Handler<Env> = async (c) => {
  const dateId = Number(c.req.query('tanggal'))
  if (!Number.isSafeInteger(dateId) || dateId < 1) return c.json({ error: 'Pilih tanggal.' }, 400)
  const categories = await database(c.env).eventPublicTickets(c.req.param('slug') ?? '', dateId, await canPreview(c), (c.req.query('promo') ?? '').slice(0, 40))
  return categories ? c.json(categories) : c.json({ error: 'Tanggal ini sudah tidak tersedia. Pilih tanggal lain.' }, 404)
}
