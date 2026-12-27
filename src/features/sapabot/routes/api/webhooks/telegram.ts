import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { timingSafeEqualStr } from '@/features/sapabot/channels/shared'
import { acknowledgeTelegramPress, parseTelegramUpdate, telegramPressId } from '@/features/sapabot/channels/telegram'

/** Takes in only what carries the secret. Telegram delivers again whatever is refused. */
export const POST: Handler<Env> = async (c) => {
  const db = database(c.env)
  const cfg = await db.sapabotChannelConfig()
  if (!cfg.telegramWebhookSecret) {
    const secured = cfg.telegramBotToken !== '' && (await db.sapabotSecureTelegram(new URL(c.req.url).host))
    return secured ? c.text('try again', 503) : c.text('unauthorized', 401)
  }
  if (!timingSafeEqualStr(c.req.header('x-telegram-bot-api-secret-token') ?? '', cfg.telegramWebhookSecret)) {
    return c.text('unauthorized', 401)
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
