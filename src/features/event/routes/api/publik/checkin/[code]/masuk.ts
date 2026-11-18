import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { checkinCode } from '@/features/event/http'
import { clientKey, jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** Staff without an account: the list's access code (`{ code, name }`) gives a session token for this list. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const accessCode = typeof body?.code === 'string' ? body.code.trim() : ''
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : ''
  if (!/^\d{6}$/.test(accessCode)) return c.json({ error: 'Kode akses berupa 6 angka.' }, 400)
  const result = await database(c.env).eventCheckinLogin(checkinCode(c), accessCode, name, clientKey(c))
  if (result === null) return c.json({ error: 'Tautan check-in tidak ditemukan.' }, 404)
  if (result === 'locked') return c.json({ error: 'Terlalu banyak kode salah. Coba lagi 15 menit lagi.' }, 429)
  if (result === 'wrong') return c.json({ error: 'Kode akses salah.' }, 403)
  return c.json(result)
}
