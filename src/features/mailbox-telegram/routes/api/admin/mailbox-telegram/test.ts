import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sendText, TelegramError } from '@/features/mailbox-telegram/telegram'

/** Sends one test message to the saved chat, whether forwarding is on or not. */
export const POST: Handler<Env> = async (c) => {
  const target = await database(c.env).mailboxTelegramTarget(false)
  if (!target) return c.json({ error: 'Simpan token bot dulu di Pengaturan.' }, 400)
  if (!target.chatId) return c.json({ error: 'Simpan chat id dulu di Pengaturan.' }, 400)
  try {
    await sendText(target, `Pesan uji dari ${new URL(c.req.url).host}. Surat yang masuk akan dikirim ke chat ini.`)
  } catch (error) {
    if (error instanceof TelegramError) return c.json({ error: `Telegram menolak: ${error.message}` }, 502)
    throw error
  }
  return c.json({ ok: true })
}
