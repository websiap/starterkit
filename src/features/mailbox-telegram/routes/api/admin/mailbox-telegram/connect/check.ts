import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { noToken, saveTelegram, telegramRefused } from '@/features/mailbox-telegram/http'
import { CODE, findConnect, sendText } from '@/features/mailbox-telegram/telegram'

/**
 * `{ code }`: whether a chat has pressed Start on a link with this code. When one has, its chat id is saved, forwarding
 * is turned on, and the chat gets a confirmation. Answers `{ chat }`, null while waiting. The page asks every few seconds.
 */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const code = body?.code
  if (typeof code !== 'string' || !CODE.test(code)) return c.json({ error: 'Kode tidak valid.' }, 400)
  const target = await database(c.env).mailboxTelegramTarget(false)
  if (!target) return noToken(c)
  try {
    const chat = await findConnect(target.token, code)
    if (!chat) return c.json({ chat: null })
    const refused = await saveTelegram(c, { 'telegram.chatId': chat.id, 'telegram.enabled': true })
    if (refused) return refused
    await sendText({ token: target.token, chatId: chat.id }, `Terhubung. Surat yang masuk ke ${new URL(c.req.url).host} akan dikirim ke chat ini.`)
    return c.json({ chat })
  } catch (error) {
    return telegramRefused(c, error)
  }
}
