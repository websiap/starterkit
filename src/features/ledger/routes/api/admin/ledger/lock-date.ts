import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { todayIn } from '@/ui/period'
import { NOT_SET_UP, parseLock } from '@/features/ledger/contract'
import { reply } from '@/features/ledger/http'

/** The lock date and its history (admin only, by path). */
export const GET: Handler<Env> = async (c) => {
  const state = await database(c.env).ledgerLockState()
  return state ? c.json(state) : c.json({ error: NOT_SET_UP.error }, 409)
}

/** `{ date, reason }`: a new lock date; null opens every period. Moving it earlier needs a reason. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseLock(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  const { books } = await database(c.env).ledgerBooks()
  return reply(c, await database(c.env).ledgerSetLockDate(c.get('user').id, input, todayIn(books?.timezone ?? 'Asia/Jakarta')))
}
