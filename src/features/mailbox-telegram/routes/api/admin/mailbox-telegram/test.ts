import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { noToken, telegramRefused } from '@/features/mailbox-telegram/http'
import { sendText } from '@/features/mailbox-telegram/telegram'

/** Sends one test message to the saved chat, whether forwarding is on or not. */
export const POST: Handler<Env> = async (c) => {
  const target = await database(c.env).mailboxTelegramTarget(false)
  if (!target) return noToken(c)
  if (!target.chatId) return c.json({ error: 'Hubungkan sebuah chat dulu.' }, 400)
  try {
    await sendText(target, `Pesan uji dari ${new URL(c.req.url).host}. Email yang masuk akan dikirim ke chat ini.`)
  } catch (error) {
    return telegramRefused(c, error)
  }
  return c.json({ ok: true })
}
