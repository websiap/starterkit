import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { noToken, telegramRefused } from '@/features/mailbox-telegram/http'
import { botName, connectCode, connectLinks } from '@/features/mailbox-telegram/telegram'

/**
 * Starts connecting a chat: a fresh code and the `t.me` links that carry it. Nothing is stored: the admin's page keeps
 * the code and asks `connect/check` with it, and only an admin can ask.
 */
export const POST: Handler<Env> = async (c) => {
  const target = await database(c.env).mailboxTelegramTarget(false)
  if (!target) return noToken(c)
  let bot: string | null
  try {
    bot = await botName(target.token)
  } catch (error) {
    return telegramRefused(c, error)
  }
  if (!bot) return c.json({ error: 'Telegram tidak memberi nama bot.' }, 502)
  const code = connectCode()
  return c.json({ bot, code, links: connectLinks(bot, code) })
}
