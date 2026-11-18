import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { allowed, tooMany } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** `{ code, contact }`: the order link again, when the email or WhatsApp number matches the order's. */
export const POST: Handler<Env> = async (c) => {
  if (!await allowed(c, 'lookup', 10, 15 * 60_000)) return tooMany(c)
  const body = await jsonInput(c)
  const code = typeof body?.code === 'string' ? body.code.slice(0, 20) : ''
  const contact = typeof body?.contact === 'string' ? body.contact.slice(0, 200) : ''
  if (!code || !contact) return c.json({ error: 'Isi kode pesanan dan email atau nomor WhatsApp.' }, 400)
  const found = await database(c.env).eventLookupOrder(code, contact)
  return found ? c.json({ url: `/pesanan/${found.code}?t=${found.token}` }) : c.json({ error: 'Pesanan tidak ditemukan. Periksa kode dan kontak yang dipakai saat memesan.' }, 404)
}
