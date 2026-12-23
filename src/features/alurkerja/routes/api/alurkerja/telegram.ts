import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { hashToken, newToken } from '@/features/alurkerja/crypto'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Makes a one-time link that opens the bot in Telegram and connects the chat to the caller's account. */
export const POST: Handler<Env> = async (c) => {
  const code = newToken()
  const result = await database(c.env).alurkerjaStartTelegramLink(c.get('user').id, await hashToken(code))
  return result.ok
    ? c.json({ url: `https://t.me/${result.data.username}?start=${code}` }, 201)
    : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}

export const DELETE: Handler<Env> = async (c) => {
  const result = await database(c.env).alurkerjaUnlinkTelegram(c.get('user').id)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
