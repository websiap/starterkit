import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { checkinCode, checkinDenied, checkinWho, idParam, invalidId } from '@/features/event/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const access = 'public'

/** Check in or out by hand (`{ action: 'in' | 'out' }`), from search. */
export const POST: Handler<Env> = async (c) => {
  const attendeeId = idParam(c, 'attendeeId')
  if (attendeeId === null) return invalidId(c)
  const who = await checkinWho(c)
  if (!who) return checkinDenied(c)
  const body = await jsonInput(c)
  if (body?.action !== 'in' && body?.action !== 'out') return c.json({ error: 'Aksi tidak valid.' }, 400)
  const result = await database(c.env).eventCheckinSet(checkinCode(c), who, attendeeId, body.action)
  return result ? c.json(result) : c.json({ error: 'Peserta tidak ditemukan.' }, 404)
}
