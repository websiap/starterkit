// Secrets this plugin makes: link tokens, API keys, and webhook secrets. Runs in the Worker and in the Durable Object.

const encoder = new TextEncoder()
const toHex = (bytes: ArrayBuffer | Uint8Array) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

/** Name the webhook secrets are encrypted under (`encryptSecret`). */
export const WEBHOOK_SECRET = 'alurkerja.webhook'
/** Name the token of the Telegram bot is encrypted under. */
export const TELEGRAM_SECRET = 'alurkerja.telegram'

/** 256 random bits as hex, too many to guess. */
export const newToken = () => toHex(crypto.getRandomValues(new Uint8Array(32)))

/** What is stored of a link token or an API key. A plain hash is enough: the input is random. */
export const hashToken = async (token: string) => toHex(await crypto.subtle.digest('SHA-256', encoder.encode(token)))

export async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)))
}

/** What Telegram sends along with each update, so the route knows the caller without asking the database. */
export const telegramWebhookSecret = (settingsKey: string) => hmacHex(settingsKey, 'alurkerja.telegram-webhook')
