// Connects, disconnects, and checks the Telegram bot. `connect`, `disconnect`, and `secure` run in the Durable Object as
// `steps(...)`: Telegram is called between the writes, one connection change at a time.
import { encryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import { getSecret, putSetting } from '@/features/settings/server'
import type { RpcContext } from '@/server/plugin'
import type { ChannelConfig, TelegramBot, TelegramStatus } from '../contract'
import { ChannelRefusal } from './shared'
import { telegramCall } from './telegram'

export const TELEGRAM_WEBHOOK_PATH = '/api/webhooks/telegram'
/** The updates that `parseTelegramUpdate` reads. */
const ALLOWED_UPDATES = ['message', 'callback_query']
const TOKEN = /\d{5,}:[\w-]{30,}/
/** A secret made by `newSecret`. */
const OWN_SECRET = /^[0-9a-f]{64}$/
const CHECK_TIMEOUT_MS = 5_000

type Context = Pick<RpcContext, 'sql' | 'storage' | 'env' | 'write'>
type Saved = { token: string; secret: string }
export type ConnectionRefusal = { error: string; status: 400 | 502 | 503 }
type WebhookInfo = { url?: string; allowed_updates?: string[]; pending_update_count?: number; last_error_message?: string }

/** The bot token in a pasted text: the token alone, or the whole message of @BotFather. */
export const findToken = (pasted: string) => TOKEN.exec(pasted)?.[0] ?? null

const newSecret = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('')

const lines = new WeakMap<SqlStorage, Promise<unknown>>()
/** Two changes at the same time could leave Telegram with one secret and the database with the other. */
function inLine<T>(sql: SqlStorage, run: () => Promise<T>): Promise<T> {
  const result = (lines.get(sql) ?? Promise.resolve()).then(run)
  lines.set(sql, result.catch(() => {}))
  return result
}

/** Reads under the lock: a running backup then holds the change up before Telegram hears of a secret that cannot be saved yet. */
const readSaved = (ctx: Context): Promise<Saved> => ctx.write(async () => ({
  token: (await getSecret(ctx.storage, ctx.env, 'sapabot.telegramBotToken')) ?? '',
  secret: (await getSecret(ctx.storage, ctx.env, 'sapabot.telegramWebhookSecret')) ?? '',
}))

async function save(ctx: Context, saved: Saved | null, userId: number | null) {
  const { SETTINGS_KEY } = ctx.env
  const token = saved && (await encryptSecret(SETTINGS_KEY, 'sapabot.telegramBotToken', saved.token))
  const secret = saved && (await encryptSecret(SETTINGS_KEY, 'sapabot.telegramWebhookSecret', saved.secret))
  await ctx.write(() => ctx.storage.transactionSync(() => {
    putSetting(ctx.sql, 'sapabot.telegramBotToken', token, userId)
    putSetting(ctx.sql, 'sapabot.telegramWebhookSecret', secret, userId)
  }))
}

const setWebhook = (token: string, url: string, secret: string) =>
  telegramCall(token, 'setWebhook', { url, secret_token: secret, allowed_updates: ALLOWED_UPDATES })
const getWebhook = (token: string) => telegramCall<WebhookInfo | undefined>(token, 'getWebhookInfo', {}, CHECK_TIMEOUT_MS)
const getBot = async (token: string): Promise<TelegramBot> => {
  const me = await telegramCall<{ first_name?: string; username?: string } | undefined>(token, 'getMe', {}, CHECK_TIMEOUT_MS)
  return { name: me?.first_name ?? '', username: me?.username ?? '' }
}

/** Telegram answers 401 to a token that was revoked, and 404 to one that never was. */
const isUnknownToken = (err: unknown) => err instanceof ChannelRefusal && (err.status === 401 || err.status === 404)

function hostOfWebhook(url: string | undefined): string | null {
  try {
    const { protocol, host, pathname } = new URL(url ?? '')
    return protocol === 'https:' && pathname === TELEGRAM_WEBHOOK_PATH ? host : null
  } catch {
    return null
  }
}

/** The address to register, or null when Telegram would refuse it: it takes only https, on four ports. */
function webhookUrl(origin: string): string | null {
  const { protocol, hostname, port } = new URL(origin)
  const isPublic = hostname.includes('.') && !/^(127|10|192\.168)\.|\.(localhost|local)$/.test(hostname)
  return protocol === 'https:' && isPublic && ['', '80', '88', '8443'].includes(port) ? origin + TELEGRAM_WEBHOOK_PATH : null
}

function refusalOf(err: unknown, origin: string): ConnectionRefusal {
  if (isUnknownToken(err)) {
    return { error: 'Telegram tidak mengenal token ini. Salin lagi tokennya dari @BotFather secara utuh, lalu coba lagi.', status: 400 }
  }
  if (err instanceof ChannelRefusal && err.status === 429) {
    return { error: 'Telegram meminta kita menunggu karena terlalu sering mencoba. Coba lagi dalam satu menit.', status: 503 }
  }
  if (err instanceof ChannelRefusal && err.status < 500) {
    return { error: `Telegram menolak alamat aplikasi ini (${new URL(origin).host}). Pastikan alamat itu bisa dibuka dari internet, lalu coba lagi.`, status: 502 }
  }
  return { error: 'Telegram tidak bisa dihubungi. Tunggu beberapa menit, lalu coba lagi.', status: 502 }
}

/**
 * Checks the token, registers this app's address with a secret of its own, and only then saves both. Without `pasted` the
 * saved token is used again.
 */
export function connectTelegram(ctx: Context, origin: string, pasted: string | null, userId: number | null): Promise<{ bot: TelegramBot } | ConnectionRefusal> {
  return inLine(ctx.sql, async () => {
    const saved = await readSaved(ctx)
    const token = pasted ? findToken(pasted) : saved.token
    if (token === null) {
      return { error: 'Ini bukan token bot. Token dari @BotFather berbentuk 123456789:ABC-DEF…, salin secara utuh.', status: 400 }
    }
    if (!token) return { error: 'Tempel dulu token dari @BotFather.', status: 400 }
    if (!settingsKeyUsable(ctx.env.SETTINGS_KEY)) return { error: 'SETTINGS_KEY belum diatur di server, jadi token tidak bisa disimpan dengan aman.', status: 503 }
    const url = webhookUrl(origin)
    if (!url) {
      return { error: 'Telegram hanya mau mengirim pesan ke alamat https yang bisa dibuka dari internet. Buka aplikasi ini lewat alamat https-nya, lalu coba lagi.', status: 400 }
    }
    try {
      const bot = await getBot(token)
      // The same bot keeps its secret: when the answer to setWebhook gets lost, Telegram and the database still agree.
      const secret = token === saved.token && OWN_SECRET.test(saved.secret) ? saved.secret : newSecret()
      await setWebhook(token, url, secret)
      await save(ctx, { token, secret }, userId)
      // The bot from before must not go on sending here. It does no harm when this fails: its secret is gone.
      if (saved.token && saved.token !== token) await removeWebhook(saved.token, origin).catch(() => {})
      return { bot }
    } catch (err) {
      return refusalOf(err, origin)
    }
  })
}

/** Leaves a webhook alone that points to another address: another installation uses the bot. */
async function removeWebhook(token: string, origin: string) {
  if (hostOfWebhook((await getWebhook(token))?.url) === new URL(origin).host) await telegramCall(token, 'deleteWebhook')
}

export function disconnectTelegram(ctx: Context, origin: string, userId: number | null): Promise<{ ok: true } | ConnectionRefusal> {
  return inLine(ctx.sql, async () => {
    const { token } = await readSaved(ctx)
    try {
      if (token) await removeWebhook(token, origin)
    } catch (err) {
      if (!isUnknownToken(err)) return { error: 'Bot belum diputus karena Telegram tidak bisa dihubungi. Tunggu beberapa menit, lalu coba lagi.', status: 502 }
    }
    await save(ctx, null, userId)
    return { ok: true }
  })
}

const nextTry = new WeakMap<SqlStorage, number>()

/**
 * For a bot that was registered by hand without a secret (up to v0.1.2): registers the same address again, now with one.
 * True when Telegram and the database have a secret. The call that led here is refused either way, and Telegram delivers
 * it again with the secret, so no message is lost.
 *
 * Whoever made that call decides nothing: the address comes from Telegram, and must be the one that was called (`host`).
 * A copy of the database on another address therefore never takes the bot away from its installation.
 */
export function secureTelegram(ctx: Context, host: string): Promise<boolean> {
  return inLine(ctx.sql, async () => {
    if ((nextTry.get(ctx.sql) ?? 0) > Date.now()) return false
    const { token, secret } = await readSaved(ctx)
    if (secret) return true
    if (!token) return false
    try {
      const { url } = (await getWebhook(token)) ?? {}
      if (hostOfWebhook(url) === host) {
        const made = newSecret()
        await setWebhook(token, url!, made)
        await save(ctx, { token, secret: made }, null)
        return true
      }
    } catch (err) {
      console.error('[sapabot/telegram] the webhook got no secret:', err)
    }
    // Strangers can call as often as they like, and must not make this app call Telegram each time.
    nextTry.set(ctx.sql, Date.now() + 60_000)
    return false
  })
}

/** Telegram's reason for messages that wait, in words an owner understands. */
function problemOf({ pending_update_count: waiting = 0, last_error_message: reason = '' }: WebhookInfo): string | null {
  if (waiting === 0 || !reason) return null
  const why =
    /\b40[13]\b/.test(reason) ? 'kunci sambungannya tidak cocok. Tekan "Hubungkan ulang".'
    : /\b5\d\d\b/.test(reason) ? 'aplikasi ini sedang gangguan. Biasanya pulih sendiri dalam beberapa menit.'
    : /time[d ]*out|connection/i.test(reason) ? 'aplikasi ini tidak menjawab. Biasanya pulih sendiri dalam beberapa menit.'
    : /resolve|ssl|certificate/i.test(reason) ? 'alamat aplikasi ini tidak bisa dibuka dari internet.'
    : `jawaban Telegram: ${reason.slice(0, 150)}`
  return `${waiting} pesan masih tertahan di Telegram: ${why}`
}

/** Asks Telegram how the bot stands. Writes nothing. */
export async function telegramStatus(cfg: Pick<ChannelConfig, 'telegramBotToken' | 'telegramWebhookSecret'>, host: string): Promise<TelegramStatus> {
  const { telegramBotToken: token, telegramWebhookSecret: secret } = cfg
  const status: TelegramStatus = { state: 'none', bot: null, host: null, problem: null, missesPresses: false }
  if (!token) return status
  try {
    const [bot, info = {}] = await Promise.all([getBot(token), getWebhook(token)])
    const target = hostOfWebhook(info.url)
    const allowed = info.allowed_updates ?? []
    return {
      state: !info.url ? 'unregistered' : target !== host ? 'elsewhere' : secret ? 'connected' : 'unsecured',
      bot,
      host: target,
      problem: problemOf(info),
      missesPresses: Boolean(info.url) && allowed.length > 0 && !allowed.includes('callback_query'),
    }
  } catch (err) {
    return { ...status, state: isUnknownToken(err) ? 'refused' : 'unreachable' }
  }
}
