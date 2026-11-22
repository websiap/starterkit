import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { CHAT_ID, saveTelegram } from '@/features/mailbox-telegram/http'
import type { TelegramChanges } from '@/features/mailbox-telegram/server'

// Under /api/admin, so admins only.

/**
 * The forwarding's state for the admin page. Never the token. The first visit also saves the app's address, for the
 * links in messages (an installation upgraded from before links has none).
 */
export const GET: Handler<Env> = async (c) => {
  const status = await database(c.env).mailboxTelegramStatus()
  if (status.appUrl) return c.json(status)
  return (await saveTelegram(c, {})) ?? c.json(await database(c.env).mailboxTelegramStatus())
}

/** `{ enabled?, chatId? }`: the on/off switch, and a chat id typed by hand (the manual way). Answers the new state. */
export const PATCH: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const changes: TelegramChanges = {}
  if (body && 'enabled' in body) {
    if (typeof body.enabled !== 'boolean') return c.json({ error: 'Nilai aktif harus benar atau salah.' }, 400)
    changes.enabled = body.enabled
  }
  if (body && 'chatId' in body) {
    const chatId = typeof body.chatId === 'string' ? body.chatId.trim() : ''
    if (!CHAT_ID.test(chatId)) return c.json({ error: 'Tulis chat id seperti -1001234567890 atau @namakanal.' }, 400)
    changes.chatId = chatId
  }
  if (!Object.keys(changes).length) return c.json({ error: 'Tidak ada yang diubah.' }, 400)
  return (await saveTelegram(c, changes)) ?? c.json(await database(c.env).mailboxTelegramStatus())
}
