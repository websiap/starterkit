import { encryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'
import type { TelegramStatus, TelegramTarget } from './contract'

// Runs inside the Db Durable Object: reads and saves the forwarding settings. The network calls happen in the Worker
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
    rules: storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM mailbox_rules WHERE telegram = 1 AND is_enabled = 1').one().n,
    appUrl: getSetting(storage.sql, 'telegram.appUrl'),
  }
}

/** Where to send, for the Worker. `requireEnabled` false: the admin's test and chat search work before forwarding is on. */
export async function target(storage: DurableObjectStorage, env: Cloudflare.Env, requireEnabled: boolean): Promise<TelegramTarget | null> {
  if (requireEnabled && !getSetting(storage.sql, 'telegram.enabled')) return null
  const token = await botToken(storage, env)
  if (!token) return null
  return { token, chatId: getSetting(storage.sql, 'telegram.chatId').trim(), appUrl: getSetting(storage.sql, 'telegram.appUrl') }
}

export type TelegramChanges = { botToken?: string; chatId?: string | null; enabled?: boolean; appUrl?: string }

/**
 * Saves the Telegram settings into the starter's `settings` table, the token encrypted as the starter does it. The
 * settings are hidden from the starter's form (its `saveSettings` refuses them), so /admin/telegram is the one place
 * that changes them. The routes validate the values first; the caller is an admin (the routes are under /api/admin).
 * 'keyMissing': SETTINGS_KEY is not usable, so a token cannot be saved.
 */
export async function save(storage: DurableObjectStorage, env: Cloudflare.Env, actorId: number, changes: TelegramChanges): Promise<'keyMissing' | null> {
  const writes: [string, unknown][] = []
  if (changes.botToken !== undefined) {
    const keyHex = (env as unknown as Record<string, unknown>).SETTINGS_KEY
    if (!settingsKeyUsable(keyHex)) return 'keyMissing'
    writes.push(['telegram.botToken', await encryptSecret(keyHex, 'telegram.botToken', changes.botToken)])
  }
  if (changes.chatId !== undefined) writes.push(['telegram.chatId', changes.chatId])
  if (changes.enabled !== undefined) writes.push(['telegram.enabled', changes.enabled])
  if (changes.appUrl !== undefined) writes.push(['telegram.appUrl', changes.appUrl])
  // After the encryption, no more `await`: the writes are one step.
  storage.transactionSync(() => {
    for (const [key, value] of writes) {
      if (value === null) storage.sql.exec('DELETE FROM settings WHERE key = ?', key)
      else storage.sql.exec(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`, key, JSON.stringify(value), actorId)
    }
  })
  return null
}
