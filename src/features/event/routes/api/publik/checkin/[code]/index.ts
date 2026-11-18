import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { checkinCode, checkinWho } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** The check-in app's list, event, dates, and tickets. Without access: 401 with the list and event names (the sign-in screen). */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const code = checkinCode(c)
  const who = await checkinWho(c)
  const app = who && await db.eventCheckinApp(code, who)
  if (app) return c.json(app)
  const gate = await db.eventCheckinGate(code)
  return gate ? c.json({ error: 'Masukkan kode akses check-in.', login: true, gate }, 401) : c.json({ error: 'Tautan check-in tidak ditemukan.' }, 404)
}
