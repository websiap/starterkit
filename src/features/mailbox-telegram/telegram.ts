import { database } from '@/server/db'
import type { TelegramChat, TelegramChats, TelegramTarget } from './contract'

// The Bot API calls, made in the Worker (the email handler and the admin routes), never in the Durable Object.
// Messages are plain text (no parse_mode), so nothing from the sender needs escaping.

/** Telegram's limit is 4096 characters; JavaScript counts UTF-16 units, at least as many, so this stays under it. */
export const PART_SIZE = 4000
/** A long body becomes at most this many messages; the last one says the rest is in the app. */
export const MAX_PARTS = 5
const TIMEOUT_MS = 10_000

/** A refusal from Telegram. Its message is Telegram's description, which never holds the token. */
export class TelegramError extends Error {}

type Reply<T> = { ok: boolean; result?: T; description?: string; parameters?: { migrate_to_chat_id?: number } }

export async function telegramCall<T>(token: string, method: string, payload: Record<string, unknown> = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    // The error of a failed fetch may quote the URL, which holds the token: say only what happened.
    throw new TelegramError('Telegram tidak bisa dihubungi.')
  }
  const reply = await response.json().catch(() => null) as Reply<T> | null
  if (!response.ok || !reply?.ok) {
    const moved = reply?.parameters?.migrate_to_chat_id
    const reason = reply?.description || `HTTP ${response.status}`
    if (response.status === 409 && /webhook/i.test(reason)) throw new TelegramError(`${reason}. Bot ini dipakai aplikasi lain lewat webhook: buat bot baru khusus untuk aplikasi ini.`)
    throw new TelegramError(moved ? `${reason}. Grup ini pindah: ganti chat id menjadi ${moved}.` : reason)
  }
  return reply.result as T
}

export const sendText = (target: TelegramTarget, text: string) =>
  telegramCall(target.token, 'sendMessage', { chat_id: target.chatId, text, link_preview_options: { is_disabled: true } })

export type ForwardedEmail = { fromAddress: string; fromName: string; toAddress: string; subject: string; bodyText: string; attachments: number }

/** Cuts `text` into pieces of at most `size`, at a line break or a space when one is near the end, never inside a surrogate pair. */
export function splitText(text: string, size: number): string[] {
  const pieces: string[] = []
  let rest = text
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size)
    if (cut < size * 0.6) cut = rest.lastIndexOf(' ', size)
    if (cut < size * 0.6) cut = size
    const code = rest.charCodeAt(cut - 1)
    if (code >= 0xd800 && code <= 0xdbff) cut -= 1
    pieces.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }
  if (rest) pieces.push(rest)
  return pieces
}

/** The messages for one email: a header, then the body in parts, at most MAX_PARTS. */
export function formatEmail(email: ForwardedEmail): string[] {
  const from = email.fromName ? `${email.fromName} <${email.fromAddress}>` : email.fromAddress
  const header = [
    `Surat baru untuk ${email.toAddress}`,
    `Dari: ${from}`,
    `Subjek: ${email.subject || '(tanpa subjek)'}`,
    ...(email.attachments ? [`Lampiran: ${email.attachments}`] : []),
  ].join('\n')
  const body = email.bodyText.trim() || '(tanpa isi teks)'
  const continued = (n: number) => `(lanjutan ${n})\n\n`
  // Room for the header on the first part and the "continued" line on the others.
  const pieces = splitText(body, PART_SIZE - header.length - 2)
  const first = pieces.shift()!
  const rest = splitText(pieces.join('\n'), PART_SIZE - continued(MAX_PARTS).length)
  const parts = [`${header}\n\n${first}`, ...rest.map((piece, i) => `${continued(i + 2)}${piece}`)]
  if (parts.length <= MAX_PARTS) return parts
  const cutNote = '\n\n… (terpotong, baca selengkapnya di aplikasi)'
  const kept = parts.slice(0, MAX_PARTS)
  kept[MAX_PARTS - 1] = kept[MAX_PARTS - 1]!.slice(0, PART_SIZE - cutNote.length).trimEnd() + cutNote
  return kept
}

/**
 * Called by the mailbox's email handler, through `waitUntil`, after a message is stored. Never throws: the message is
 * already in the inbox, and a failure here must not fail the delivery. Logs without the token or the mail's content.
 */
export async function forwardEmail(env: Cloudflare.Env, emailId: string, email: ForwardedEmail): Promise<void> {
  try {
    const target = await database(env).mailboxTelegramTarget(true)
    if (!target?.chatId) return
    for (const text of formatEmail(email)) await sendText(target, text)
  } catch (error) {
    console.warn('mailbox-telegram: forwarding failed', emailId, error instanceof TelegramError ? error.message : 'unexpected error')
  }
}

type UpdateChat = { id: number | string; type?: string; title?: string; username?: string; first_name?: string; last_name?: string }
type Update = { update_id: number; message?: { chat?: UpdateChat; text?: string }; channel_post?: { chat?: UpdateChat }; my_chat_member?: { chat?: UpdateChat } }

const chatOf = (chat: UpdateChat): TelegramChat => ({
  id: String(chat.id), type: chat.type ?? 'unknown',
  title: chat.title || (chat.username ? `@${chat.username}` : [chat.first_name, chat.last_name].filter(Boolean).join(' ')) || String(chat.id),
})

/** The bot's username, which also proves the token works. */
export const botName = async (token: string) => (await telegramCall<{ username?: string }>(token, 'getMe')).username ?? null

/** A one-time code for a `start` link: 128 random bits in the characters Telegram allows there (A-Z, a-z, 0-9, _ and -). */
export function connectCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export const CODE = /^[A-Za-z0-9_-]{16,64}$/

export const connectLinks = (bot: string, code: string) => ({
  private: `https://t.me/${bot}?start=${code}`,
  group: `https://t.me/${bot}?startgroup=${code}`,
})

/**
 * The chat that sent `/start <code>` (a private chat through the `start` link, a group through `startgroup`, where the
 * command reads `/start@bot <code>`), or null when none has yet. Once found, the updates up to it are confirmed, so
 * they are not read again.
 */
export async function findConnect(token: string, code: string): Promise<TelegramChat | null> {
  const updates = await telegramCall<Update[]>(token, 'getUpdates', { allowed_updates: ['message'] })
  const start = new RegExp(`^/start(?:@\\w+)?\\s+${code}\\s*$`)
  const update = updates.find(candidate => candidate.message?.chat && start.test(candidate.message.text ?? ''))
  if (!update) return null
  await telegramCall(token, 'getUpdates', { offset: update.update_id + 1, limit: 1, timeout: 0 })
  return chatOf(update.message!.chat!)
}

/** The bot's name and the chats that wrote to it lately (getUpdates keeps about a day). Fails while the bot has a webhook. */
export async function findChats(token: string): Promise<TelegramChats> {
  const bot = await botName(token)
  const updates = await telegramCall<Update[]>(token, 'getUpdates', { allowed_updates: ['message', 'channel_post', 'my_chat_member'] })
  const chats = new Map<string, TelegramChat>()
  for (const update of updates) {
    const chat = update.message?.chat ?? update.channel_post?.chat ?? update.my_chat_member?.chat
    if (chat) chats.set(String(chat.id), chatOf(chat))
  }
  return { bot, chats: [...chats.values()] }
}
