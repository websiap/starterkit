import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { bad, idParam, invalidId } from '@/features/event/http'
import { database } from '@/server/db'

/** "Sudah dihubungi": the organizer told this buyer about the change, or takes that back. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  const changeId = idParam(c, 'changeId')
  const orderId = idParam(c, 'orderId')
  if (id === null || changeId === null || orderId === null) return invalidId(c)
  const contacted = (await jsonInput(c))?.contacted
  if (typeof contacted !== 'boolean') return bad(c, 'Data tidak valid.')
  const saved = await database(c.env).eventSetContacted(id, changeId, orderId, contacted, c.get('user').username)
  return saved ? c.json({ contacted }) : c.json({ error: 'Pesanan ini tidak ada lagi di daftar. Muat ulang halaman.' }, 404)
}
