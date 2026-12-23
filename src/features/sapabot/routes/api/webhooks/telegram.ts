import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { timingSafeEqualStr } from '@/features/sapabot/channels/shared'
import { acknowledgeTelegramPress, parseTelegramUpdate, telegramPressId } from '@/features/sapabot/channels/telegram'

export const POST: Handler<Env> = async (c) => {
  const cfg = await database(c.env).sapabotChannelConfig()
  if (cfg.telegramWebhookSecret) {
    const provided = c.req.header('x-telegram-bot-api-secret-token') ?? ''
    if (!timingSafeEqualStr(provided, cfg.telegramWebhookSecret)) {
      return c.text('unauthorized', 401)
    }
  }

  const body = await c.req.json().catch(() => null)
  if (!body) return c.text('bad json', 400)

  const msg = await parseTelegramUpdate(body, cfg)
  if (!msg) {
    const pressId = telegramPressId(body)
    if (pressId) await acknowledgeTelegramPress(pressId, cfg.telegramBotToken)
    return c.text('ok', 200)
  }

  const agent = c.env.AGENT.get(c.env.AGENT.idFromName(`${msg.channel}:${msg.channelUserId}`))
  await agent.ingest(msg)
  return c.text('ok', 200)
}
