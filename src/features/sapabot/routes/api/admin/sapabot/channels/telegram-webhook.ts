import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { telegramMissesPresses } from '@/features/sapabot/channels/telegram'

/** Asks Telegram whether the webhook brings presses on menu buttons. */
export const GET: Handler<Env> = async (c) => {
  const { telegramBotToken } = await database(c.env).sapabotChannelConfig()
  return c.json({ missesPresses: telegramBotToken ? await telegramMissesPresses(telegramBotToken) : null })
}
