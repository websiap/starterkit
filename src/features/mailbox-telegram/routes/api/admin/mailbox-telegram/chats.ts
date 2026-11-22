import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { noToken, telegramRefused } from '@/features/mailbox-telegram/http'
import { findChats } from '@/features/mailbox-telegram/telegram'

/** The bot's name and the chats that wrote to it lately, to pick a chat id from. */
export const GET: Handler<Env> = async (c) => {
  const target = await database(c.env).mailboxTelegramTarget(false)
  if (!target) return noToken(c)
  try {
    return c.json(await findChats(target.token))
  } catch (error) {
    return telegramRefused(c, error)
  }
}
