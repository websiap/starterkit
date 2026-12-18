import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, notFound } from '@/features/sites/http'

/** Sends a test alert now to Telegram and email, whatever the switches say, and logs it. */
export const POST: Handler<Env> = async c => {
  const result = await database(c.env).alertsTest(actorOf(c))
  if (!result) return notFound(c)
  if (result.telegram === 'off' && result.email === 'off') return c.json({ error: 'Isi token bot dan chat id Telegram, atau alamat email, di Pengaturan > Peringatan dulu.' }, 400)
  if (result.telegram === 'failed') return c.json({ error: `Telegram menolak: ${result.telegram_error}` }, 502)
  return c.json(result)
}
