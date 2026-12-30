import type { Handler } from 'hono'
import { APP_NAME } from '@/app.config'
import { jsonInput } from '@/features/auth/http'
import { settingsKeyUsable } from '@/features/settings/crypto'
import { hashToken, telegramWebhookSecret } from '@/features/alurkerja/crypto'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

type Update = { message?: { text?: string; chat?: { id?: number; type?: string; first_name?: string; last_name?: string; username?: string } } }

/**
 * What people write to the bot, sent by Telegram. The answer to the request is the bot's reply. Only a link code and
 * `/stop` reach the database: anyone on Telegram may write to the bot.
 */
export const POST: Handler<Env> = async (c) => {
  if (!settingsKeyUsable(c.env.SETTINGS_KEY)) return c.json({ error: 'Kunci rahasia aplikasi (SETTINGS_KEY) belum dipasang di server. Minta pemasang aplikasi untuk mengisinya.' }, 500)
  const given = c.req.header('X-Telegram-Bot-Api-Secret-Token') ?? ''
  // Hashes are compared, so the time it takes says nothing about the secret.
  if (await hashToken(given) !== await hashToken(await telegramWebhookSecret(c.env.SETTINGS_KEY))) return c.json({ error: 'Tidak diizinkan.' }, 401)

  const { chat, text = '' } = (await jsonInput(c) as Update | null)?.message ?? {}
  // In a group everyone would read one person's notifications.
  if (!chat?.id || chat.type !== 'private') return c.json({})
  const id = String(chat.id)
  const reply = (message: string) => c.json({ method: 'sendMessage', chat_id: chat.id, text: message })

  const code = /^\/start ([0-9a-f]{64})$/.exec(text.trim())?.[1]
  if (code) {
    const name = [chat.first_name, chat.last_name].filter(Boolean).join(' ') || chat.username || 'Telegram'
    const account = await database(c.env).alurkerjaFinishTelegramLink(await hashToken(code), { id, name: name.slice(0, 100) })
    return reply(account
      ? `✅ Terhubung dengan akun ${account} di ${APP_NAME}. Notifikasi Anda akan dikirim ke sini. Kirim /stop untuk berhenti.`
      : `Tautan ini sudah dipakai atau kedaluwarsa. Buat tautan baru dari lonceng notifikasi di ${APP_NAME}.`)
  }
  if (/^\/stop\b/.test(text.trim())) {
    const count = await database(c.env).alurkerjaUnlinkTelegramChat(id)
    return reply(count ? 'Terputus. Notifikasi tidak lagi dikirim ke sini.' : 'Chat ini tidak terhubung dengan akun mana pun.')
  }
  return reply(`Bot ini mengirim notifikasi ${APP_NAME}. Untuk menghubungkan akun, buka lonceng notifikasi di aplikasi lalu pilih Telegram. Kirim /stop untuk berhenti.`)
}
