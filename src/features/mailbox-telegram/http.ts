import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { TelegramError } from './telegram'

// Helpers for the Telegram plugin's admin routes (a file under routes/ would be served as a route).

/**
 * Saves Telegram settings as the signed-in admin, through the starter's settings (validation, encryption of the token,
 * the write lock). Null when saved; otherwise the response to send.
 */
export async function saveTelegram(c: Context<Env>, changes: Record<string, unknown>): Promise<Response | null> {
  const result = await database(c.env).saveSettings(sessionToken(c), 'mailbox-telegram', changes)
  if ('errors' in result) return c.json({ error: Object.values(result.errors)[0] ?? 'Pengaturan tidak valid.' }, 422)
  if ('error' in result) return c.json({ error: result.error }, result.status as 400)
  return null
}

export const noToken = (c: Context<Env>) => c.json({ error: 'Simpan token bot dulu.' }, 400)

/** Telegram's refusal as a 502; anything else is a bug and goes on to the error handler. */
export function telegramRefused(c: Context<Env>, error: unknown) {
  if (error instanceof TelegramError) return c.json({ error: `Telegram menolak: ${error.message}` }, 502)
  throw error
}
