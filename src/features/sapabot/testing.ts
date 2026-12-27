// Helpers for this plugin's tests.
import { env, runInDurableObject } from 'cloudflare:test'
import { encryptSecret } from '@/features/settings/crypto'
import { putSetting } from '@/features/settings/server'

export const TELEGRAM_SECRET = 'a'.repeat(64)

export const inDatabase = <T>(run: (storage: DurableObjectStorage) => T) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => run(storage))

/** A bot as `connectTelegram` leaves it, or with `secret` null as an installation up to v0.1.2 could have it. */
export async function saveTelegram(token = '123:ABC', secret: string | null = TELEGRAM_SECRET) {
  const values = {
    'sapabot.telegramBotToken': await encryptSecret(env.SETTINGS_KEY, 'sapabot.telegramBotToken', token),
    'sapabot.telegramWebhookSecret': secret && (await encryptSecret(env.SETTINGS_KEY, 'sapabot.telegramWebhookSecret', secret)),
  }
  await inDatabase(({ sql }) => { for (const [key, value] of Object.entries(values)) putSetting(sql, key, value, null) })
}
