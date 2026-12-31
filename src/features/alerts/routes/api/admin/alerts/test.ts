import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { sendTest } from '@/features/alerts/telegram'

/** Sends a test message to the configured chat, even while alerts are turned off. */
export const POST: Handler<Env> = async c => {
  const { status, error } = await sendTest(c.env)
  if (status === 'off') return c.json({ error: 'Isi token bot dan chat id di Pengaturan dulu.' }, 400)
  if (status === 'failed') return c.json({ error: `Telegram menolak: ${error}` }, 502)
  return c.json({ sent: true })
}
