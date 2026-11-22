import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { saveTelegram, telegramRefused } from '@/features/mailbox-telegram/http'
import { botName } from '@/features/mailbox-telegram/telegram'

/** `{ token }`: checks the token with Telegram (getMe), then saves it. Answers `{ bot }`, the bot's username. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  if (!/^\d+:[A-Za-z0-9_-]{30,}$/.test(token)) return c.json({ error: 'Token bot berbentuk 123456:ABC-DEF... dari @BotFather.' }, 400)
  let bot: string | null
  try {
    bot = await botName(token)
  } catch (error) {
    return telegramRefused(c, error)
  }
  return (await saveTelegram(c, { 'telegram.botToken': token })) ?? c.json({ bot })
}
