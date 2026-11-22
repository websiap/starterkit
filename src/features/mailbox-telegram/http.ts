import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { TelegramChanges } from './server'
import { TelegramError } from './telegram'

// Helpers for the Telegram plugin's admin routes (a file under routes/ would be served as a route).

export { BOT_TOKEN, CHAT_ID } from './settings'

/**
 * Saves Telegram settings as the signed-in admin. Null when saved; otherwise the response to send. The app's address is
 * saved along, from this request, for the links in the messages: the email handler has no request to learn it from.
 */
export async function saveTelegram(c: Context<Env>, changes: TelegramChanges): Promise<Response | null> {
  const result = await database(c.env).mailboxTelegramSave(c.get('user').id, { ...changes, appUrl: new URL(c.req.url).origin })
  return result === 'keyMissing' ? c.json({ error: 'SETTINGS_KEY belum diatur di Worker, jadi token tidak bisa disimpan.' }, 503) : null
}

export const noToken = (c: Context<Env>) => c.json({ error: 'Simpan token bot dulu.' }, 400)

/** Telegram's refusal as a 502; anything else is a bug and goes on to the error handler. */
export function telegramRefused(c: Context<Env>, error: unknown) {
  if (error instanceof TelegramError) return c.json({ error: `Telegram menolak: ${error.message}` }, 502)
  throw error
}
