import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { orderKey, orderMissing } from '@/features/event/http'
import { database } from '@/server/db'

export const access = 'public'

/** "Saya sudah bayar" on a transfer order: the organizer sees it marked and checks the transfer. */
export const POST: Handler<Env> = async (c) => {
  const { code, token } = orderKey(c)
  const result = await database(c.env).eventReportTransfer(code, token)
  if (result === null) return orderMissing(c)
  return result ? c.json({ reported: true }) : c.json({ error: 'Pesanan ini tidak menunggu transfer.' }, 409)
}
