import type { Context, Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { decryptSecret, encryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import { parseBotToken } from '@/features/alurkerja/contract-automation'
import { TELEGRAM_SECRET, telegramWebhookSecret } from '@/features/alurkerja/crypto'
import { callTelegram, TelegramError } from '@/features/alurkerja/telegram-api'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

const call = <T>(token: string, method: string, params?: Record<string, unknown>) => callTelegram<T>((url, init) => fetch(url, init), token, method, params)
const noKey = (c: Context<Env>) => c.json({ error: 'Kunci rahasia aplikasi (SETTINGS_KEY) belum dipasang di server. Minta pemasang aplikasi untuk mengisinya.' }, 500)

export const GET: Handler<Env> = async (c) => c.json({ bot: await database(c.env).alurkerjaGetTelegramBot() })

/** Sets the bot up, or gives it a new token or address: checks the token with Telegram and has messages to the bot sent here. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseBotToken(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 400)
  if (!settingsKeyUsable(c.env.SETTINGS_KEY)) return noKey(c)
  const { token, botId } = input.data
  const db = database(c.env)
  // Asked before Telegram is: `saveBot` refuses too, but then the other bot would already send its messages here.
  const old = await db.alurkerjaGetTelegramBot()
  if (old && old.botId !== botId) return c.json({ error: `Putuskan @${old.username} dulu sebelum memasang bot lain.` }, 409)

  const { origin } = new URL(c.req.url)
  let username: string
  try {
    username = (await call<{ username: string }>(token, 'getMe')).username
    await call(token, 'setWebhook', {
      url: `${origin}/api/v1/telegram`,
      secret_token: await telegramWebhookSecret(c.env.SETTINGS_KEY),
      allowed_updates: ['message'],
      drop_pending_updates: true,
    })
  } catch (error) {
    if (error instanceof TelegramError) return c.json({ error: error.message }, 400)
    throw error
  }
  const tokenEnc = await encryptSecret(c.env.SETTINGS_KEY, TELEGRAM_SECRET, token)
  const result = await db.alurkerjaSaveTelegramBot(c.get('user').id, { botId, username, tokenEnc, origin })
  return result.ok ? c.json({ bot: result.data }) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}

/** Removes the bot and all links. Telegram may be out of reach or the token revoked: the bot is removed here all the same. */
export const DELETE: Handler<Env> = async (c) => {
  if (!settingsKeyUsable(c.env.SETTINGS_KEY)) return noKey(c)
  const result = await database(c.env).alurkerjaDeleteTelegramBot(c.get('user').id)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  try {
    await call(await decryptSecret(c.env.SETTINGS_KEY, TELEGRAM_SECRET, result.data.tokenEnc), 'deleteWebhook')
  } catch (error) {
    console.warn('AlurKerja: Telegram webhook not removed', error instanceof TelegramError ? error.message : 'token not readable')
  }
  return c.json({ deleted: true })
}
