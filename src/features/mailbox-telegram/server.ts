import { settingsKeyUsable } from '@/features/settings/crypto'
import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'
import type { TelegramStatus, TelegramTarget } from './contract'

// Runs inside the Db Durable Object: reads the forwarding settings. The network calls happen in the Worker
// (telegram.ts), never here, so a slow Telegram cannot hold up the database.

/** The bot token, or null when none is saved or it cannot be decrypted (SETTINGS_KEY missing or changed). */
async function botToken(storage: DurableObjectStorage, env: Cloudflare.Env): Promise<string | null> {
  try {
    return (await getSecret(storage, env, 'telegram.botToken'))?.trim() || null
  } catch {
    return null
  }
}

/** What the admin page shows. Never carries the token. */
export async function status(storage: DurableObjectStorage, env: Cloudflare.Env): Promise<TelegramStatus> {
  const saved = storage.sql.exec<{ n: number }>("SELECT count(*) AS n FROM settings WHERE key = 'telegram.botToken'").one().n > 0
  return {
    enabled: getSetting(storage.sql, 'telegram.enabled'),
    tokenSaved: saved,
    tokenUsable: saved && (await botToken(storage, env)) !== null,
    settingsKeyMissing: !settingsKeyUsable((env as unknown as Record<string, unknown>).SETTINGS_KEY),
    chatId: getSetting(storage.sql, 'telegram.chatId').trim(),
  }
}

/** Where to send, for the Worker. `requireEnabled` false: the admin's test and chat search work before forwarding is on. */
export async function target(storage: DurableObjectStorage, env: Cloudflare.Env, requireEnabled: boolean): Promise<TelegramTarget | null> {
  if (requireEnabled && !getSetting(storage.sql, 'telegram.enabled')) return null
  const token = await botToken(storage, env)
  if (!token) return null
  return { token, chatId: getSetting(storage.sql, 'telegram.chatId').trim() }
}
