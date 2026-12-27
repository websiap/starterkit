import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { telegramStatus } from '@/features/sapabot/channels/telegram-connection'

/** Asks Telegram how the bot stands. */
export const GET: Handler<Env> = async (c) =>
  c.json(await telegramStatus(await database(c.env).sapabotChannelConfig(), new URL(c.req.url).host))

/** `{ token? }`: connects the bot of that token, or the saved one again. */
export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null
  const pasted = typeof body?.token === 'string' ? body.token.trim() : ''
  const result = await database(c.env).sapabotConnectTelegram(new URL(c.req.url).origin, pasted || null, c.get('user')?.id ?? null)
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}

export const DELETE: Handler<Env> = async (c) => {
  const result = await database(c.env).sapabotDisconnectTelegram(new URL(c.req.url).origin, c.get('user')?.id ?? null)
  return 'error' in result ? c.json({ error: result.error }, result.status) : c.json(result)
}
