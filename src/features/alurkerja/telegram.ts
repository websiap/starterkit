// Telegram: the organization's one bot, the chats its members linked, and the messages. `notifyUsers` (activity.ts) adds
// a job per notification of a linked member; the alarm sends them outside the write lock (scheduler.ts calls
// `sendTelegrams`). A message holds what the bell shows: a title and a link. Runs inside the Durable Object.

import { decryptSecret } from '@/features/settings/crypto'
import type { RpcContext } from '@/server/plugin'
import { logActivity, notifyUsers } from './activity'
import { TELEGRAM_CODE_MINUTES, type TelegramBot, type TelegramLink } from './contract-automation'
import { TELEGRAM_SECRET } from './crypto'
import { jobById, retryLater, type JobRow } from './jobs'
import { emitChange } from './realtime'
import { callTelegram, TelegramError } from './telegram-api'
import type { Fetcher } from './webhooks'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }
type BotRow = { bot_id: string; username: string; token_enc: string; origin: string; last_error: string | null; last_error_at: number | null }

/** Chats written to at the same time, and per run of the alarm (scheduler.ts counts them against its requests). */
const PARALLEL = 5
/** Telegram takes 4,096 characters. */
const MAX_TEXT = 4000

const NO_BOT = { ok: false as const, status: 404, error: 'Bot Telegram belum dipasang.' }

const botRow = (sql: SqlStorage): BotRow | null =>
  sql.exec<BotRow>('SELECT bot_id, username, token_enc, origin, last_error, last_error_at FROM ak_telegram_bot WHERE id = 1').toArray()[0] ?? null

// --- The bot (admin) ---

export function getBot(sql: SqlStorage): TelegramBot | null {
  const row = botRow(sql)
  return row && {
    botId: row.bot_id,
    username: row.username,
    origin: row.origin,
    linked: sql.exec<{ n: number }>('SELECT count(*) AS n FROM ak_telegram_links').one().n,
    lastError: row.last_error,
    lastErrorAt: row.last_error_at,
  }
}

export type BotInput = { botId: string; username: string; tokenEnc: string; origin: string }

/** Stores the bot, or a new token of the same bot. Chats belong to one bot, so another one needs a disconnect first. */
export function saveBot(sql: SqlStorage, actorId: number, input: BotInput, now: number): Result<TelegramBot> {
  const old = botRow(sql)
  if (old && old.bot_id !== input.botId) return { ok: false, status: 409, error: `Putuskan @${old.username} dulu sebelum memasang bot lain.` }
  sql.exec(
    'INSERT OR REPLACE INTO ak_telegram_bot (id, bot_id, username, token_enc, origin, updated_at) VALUES (1, ?, ?, ?, ?, ?)',
    input.botId, input.username, input.tokenEnc, input.origin, now,
  )
  logActivity(sql, actorId, 'telegram.saved', 'org', null, `Memasang bot Telegram @${input.username}`, undefined, now)
  return { ok: true, data: getBot(sql)! }
}

/** Removes the bot and every linked chat. Returns the encrypted token, for the route to switch the bot's webhook off. */
export function deleteBot(sql: SqlStorage, actorId: number, now: number): Result<{ tokenEnc: string }> {
  const row = botRow(sql)
  if (!row) return NO_BOT
  for (const { user_id } of sql.exec<{ user_id: number }>('DELETE FROM ak_telegram_links RETURNING user_id').toArray()) {
    emitChange(sql, { t: 'notifications', userId: user_id })
  }
  sql.exec('DELETE FROM ak_telegram_codes')
  sql.exec('DELETE FROM ak_telegram_bot')
  logActivity(sql, actorId, 'telegram.deleted', 'org', null, `Memutuskan bot Telegram @${row.username}`, undefined, now)
  return { ok: true, data: { tokenEnc: row.token_enc } }
}

// --- A member's chat ---

/** What the bell shows about Telegram, or null without a bot. */
export function telegramOf(sql: SqlStorage, userId: number): TelegramLink | null {
  const bot = sql.exec<{ username: string }>('SELECT username FROM ak_telegram_bot WHERE id = 1').toArray()[0]
  if (!bot) return null
  const link = sql.exec<{ name: string }>('SELECT name FROM ak_telegram_links WHERE user_id = ?', userId).toArray()[0]
  return { bot: bot.username, chat: link?.name ?? null }
}

/** Keeps the hash of a one-time code that links the chat it is sent from; a new code replaces the last one. */
export function startLink(sql: SqlStorage, userId: number, codeHash: string, now: number): Result<{ username: string }> {
  const bot = botRow(sql)
  if (!bot) return NO_BOT
  sql.exec(
    'INSERT OR REPLACE INTO ak_telegram_codes (user_id, code_hash, expires_at) VALUES (?, ?, ?)',
    userId, codeHash, now + TELEGRAM_CODE_MINUTES * 60_000,
  )
  return { ok: true, data: { username: bot.username } }
}

/** `/start <code>` arrived: links the chat. Returns the name of the account, or null when the code is not (or no longer) good. */
export function finishLink(sql: SqlStorage, codeHash: string, chat: { id: string; name: string }, now: number): string | null {
  const code = sql.exec<{ user_id: number; expires_at: number }>('DELETE FROM ak_telegram_codes WHERE code_hash = ? RETURNING user_id, expires_at', codeHash).toArray()[0]
  if (!code || code.expires_at <= now || !botRow(sql)) return null
  const user = sql.exec<{ name: string }>(
    "SELECT COALESCE(NULLIF(display_name, ''), username) AS name FROM users WHERE id = ? AND active = 1",
    code.user_id,
  ).toArray()[0]
  if (!user) return null
  sql.exec('INSERT OR REPLACE INTO ak_telegram_links (user_id, chat_id, name, created_at) VALUES (?, ?, ?, ?)', code.user_id, chat.id, chat.name, now)
  logActivity(sql, code.user_id, 'telegram.linked', 'org', null, 'Menghubungkan Telegram untuk notifikasi', undefined, now)
  emitChange(sql, { t: 'notifications', userId: code.user_id })
  return user.name
}

/** Messages still waiting are dropped by the alarm, which finds no chat for them. */
export function unlinkUser(sql: SqlStorage, userId: number): Result<{ deleted: true }> {
  sql.exec('DELETE FROM ak_telegram_links WHERE user_id = ?', userId)
  emitChange(sql, { t: 'notifications', userId })
  return { ok: true, data: { deleted: true } }
}

/** `/stop` arrived: unlinks every account of the chat. Returns how many. */
export function unlinkChat(sql: SqlStorage, chatId: string): number {
  const rows = sql.exec<{ user_id: number }>('DELETE FROM ak_telegram_links WHERE chat_id = ? RETURNING user_id', chatId).toArray()
  for (const { user_id } of rows) emitChange(sql, { t: 'notifications', userId: user_id })
  return rows.length
}

// --- Messages (the alarm) ---

type Notice = { userId: number; title: string; href: string }
type Message = { userId: number; jobs: JobRow[]; text: string }

/** One message per member, holding as many of the due notices as fit; the rest stay due and follow at once. */
function messages(jobs: JobRow[], origin: string, limit: number): Message[] {
  const byUser = new Map<number, Message>()
  for (const job of jobs) {
    const { userId, title, href } = JSON.parse(job.payload_json) as Notice
    const part = href ? `${title}\n${origin}${href}` : title
    const message = byUser.get(userId)
    if (!message) {
      if (byUser.size < limit) byUser.set(userId, { userId, jobs: [job], text: part })
    } else if (message.text.length + part.length + 2 <= MAX_TEXT) {
      message.jobs.push(job)
      message.text += `\n\n${part}`
    }
  }
  return [...byUser.values()]
}

/** Sends the due messages, at most `limit`. One that fails is tried again later; a chat that is gone is unlinked. */
export async function sendTelegrams(ctx: RpcContext, jobs: JobRow[], limit: number, fetcher: Fetcher, clock: () => number): Promise<void> {
  if (!jobs.length) return
  const bot = botRow(ctx.sql)
  const token = bot && await decryptSecret(ctx.env.SETTINGS_KEY, TELEGRAM_SECRET, bot.token_enc).catch(() => null)
  const list = messages(jobs, bot?.origin ?? '', limit)
  for (let i = 0; i < list.length; i += PARALLEL) {
    await Promise.all(list.slice(i, i + PARALLEL).map(async (message) => {
      const chat = ctx.sql.exec<{ chat_id: string }>(
        'SELECT l.chat_id FROM ak_telegram_links l JOIN users u ON u.id = l.user_id WHERE l.user_id = ? AND u.active = 1',
        message.userId,
      ).toArray()[0]
      let failure: TelegramError | null = null
      if (bot && chat) {
        try {
          if (!token) throw new TelegramError('Token bot tidak bisa dibaca. Pasang ulang token bot.', null)
          await callTelegram(fetcher, token, 'sendMessage', { chat_id: chat.chat_id, text: message.text, link_preview_options: { is_disabled: true } })
        } catch (error) {
          failure = error instanceof TelegramError ? error : new TelegramError('Gagal mengirim.', null)
        }
      }
      await ctx.write(() => ctx.storage.transactionSync(() => record(ctx.sql, message, chat?.chat_id ?? null, failure, clock())))
    }))
  }
}

function record(sql: SqlStorage, message: Message, chatId: string | null, failure: TelegramError | null, now: number): void {
  for (const { id } of message.jobs) {
    const job = jobById(sql, id)
    if (job && (!failure || failure.chatGone || !retryLater(sql, job, failure.message, now))) sql.exec('DELETE FROM ak_jobs WHERE id = ?', id)
  }
  if (failure?.chatGone) {
    // The member may have linked another chat while this message was on its way: that one stays.
    const gone = sql.exec('DELETE FROM ak_telegram_links WHERE user_id = ? AND chat_id = ? RETURNING user_id', message.userId, chatId).toArray()
    if (gone.length) {
      notifyUsers(sql, [message.userId], 'telegram_off', 'Telegram terputus karena bot diblokir atau chat dihapus. Hubungkan lagi dari lonceng notifikasi.', '', null, now)
    }
  } else if (failure) {
    sql.exec('UPDATE ak_telegram_bot SET last_error = ?, last_error_at = ? WHERE id = 1', failure.message.slice(0, 300), now)
  } else if (chatId !== null) {
    sql.exec('UPDATE ak_telegram_bot SET last_error = NULL, last_error_at = NULL WHERE id = 1 AND last_error IS NOT NULL')
  }
}
