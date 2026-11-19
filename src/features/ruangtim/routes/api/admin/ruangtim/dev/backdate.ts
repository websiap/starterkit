import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseBackdate } from '../../../../../dev'
import { answer, invalid, userIdOf } from '../../../../../http'

/** Development only (dev.ts): moves seeded cards, ticks, comments back in time and adds past check-in rounds. */
export const POST: Handler<Env> = async c => {
  if (!import.meta.env.DEV) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const input = parseBackdate(await jsonInput(c))
  if (!input) return invalid(c)
  return answer(c, await database(c.env).ruangtimDevBackdate(userIdOf(c), input))
}
