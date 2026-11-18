import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { checkinCode, checkinDenied, checkinWho } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** Statistik, optionally for one date (`?tanggal=`). */
export const GET: Handler<Env> = async (c) => {
  const who = await checkinWho(c)
  if (!who) return checkinDenied(c)
  const date = c.req.query('tanggal') ?? ''
  const result = await database(c.env).eventCheckinStats(checkinCode(c), who, /^[1-9]\d{0,9}$/.test(date) ? Number(date) : null)
  return result ? c.json(result) : checkinDenied(c)
}
