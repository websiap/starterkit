import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { findChats, TelegramError } from '@/features/mailbox-telegram/telegram'

/** The bot's name and the chats that wrote to it lately, to pick a chat id from. */
export const GET: Handler<Env> = async (c) => {
  const target = await database(c.env).mailboxTelegramTarget(false)
  if (!target) return c.json({ error: 'Simpan token bot dulu di Pengaturan.' }, 400)
  try {
    return c.json(await findChats(target.token))
  } catch (error) {
    if (error instanceof TelegramError) return c.json({ error: `Telegram menolak: ${error.message}` }, 502)
    throw error
  }
}
