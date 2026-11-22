import { database } from '@/server/db'
import type { TelegramStyle } from '@/features/mailbox-rules/contract'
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

export const sendText = (target: Pick<TelegramTarget, 'token' | 'chatId'>, text: string, html = false) =>
  telegramCall(target.token, 'sendMessage', { chat_id: target.chatId, text, link_preview_options: { is_disabled: true }, ...(html ? { parse_mode: 'HTML' } : {}) })

export type ForwardedEmail = { id: string; fromAddress: string; fromName: string; toAddress: string; subject: string; bodyText: string; attachments: number }

/** Cuts `text` into pieces of at most `size`, at a line break or a space when one is near the end, never inside a surrogate pair. */
export function splitText(text: string, size: number): string[] {
  const pieces: string[] = []
  let rest = text
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n', size)
    if (cut < size * 0.6) cut = rest.lastIndexOf(' ', size)
    if (cut < size * 0.6) cut = size
    const code = rest.charCodeAt(cut - 1)
    if (code >= 0xd800 && code <= 0xdbff && cut > 1) cut -= 1
    pieces.push(rest.slice(0, cut).trimEnd())
    rest = rest.slice(cut).trimStart()
  }
  if (rest) pieces.push(rest)
  return pieces
}

/** For Telegram's HTML: only these three need escaping. */
export const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Where to read a message in the app, when the app's address is known (saved from the admin's requests). */
export const mailLink = (appUrl: string, id: string) => (appUrl ? `${appUrl}/app/mail?m=${encodeURIComponent(id)}` : '')

export type Formatted = { parts: string[]; html: boolean }
const SHORT_LENGTH = 300

/**
 * The messages for one email in a rule's style. `full`: a header and the whole text, in parts of at most PART_SIZE, at
 * most MAX_PARTS. `short`: the header, a snippet, one message. `notify`: one line. The link to the app, when known, ends
 * the header (or the line). `rich`: Telegram's HTML, bold labels, everything from the mail escaped; the pieces are cut
 * before escaping, then cut again if escaping made one too long.
 */
export function formatEmail(email: ForwardedEmail, style: TelegramStyle, appUrl = ''): Formatted {
  const { rich } = style
  const text = (value: string) => (rich ? escapeHtml(value) : value)
  const bold = (value: string) => (rich ? `<b>${escapeHtml(value)}</b>` : value)
  const from = email.fromName ? `${email.fromName} <${email.fromAddress}>` : email.fromAddress
  const subject = email.subject || '(tanpa subjek)'
  const link = mailLink(appUrl, email.id)
  const linkLine = !link ? '' : rich ? `<a href="${escapeHtml(link)}">Buka di aplikasi</a>` : `Buka: ${link}`

  if (style.format === 'notify') {
    const line = `${rich ? bold(email.fromName || email.fromAddress) : email.fromName || email.fromAddress}: ${text(subject)}`
    return { parts: [[line, linkLine].filter(Boolean).join('\n')], html: rich }
  }

  const header = [
    rich ? `<b>Email baru</b> untuk ${text(email.toAddress)}` : `Email baru untuk ${email.toAddress}`,
    `${bold('Dari:')} ${text(from)}`,
    `${bold('Subjek:')} ${text(subject)}`,
    ...(email.attachments ? [`${bold('Lampiran:')} ${email.attachments}`] : []),
    ...(linkLine ? [linkLine] : []),
  ].join('\n')
  const body = email.bodyText.trim() || '(tanpa isi teks)'

  if (style.format === 'short') {
    const collapsed = body.replace(/\s+/g, ' ')
    const snippet = collapsed.length <= SHORT_LENGTH ? collapsed : `${splitText(collapsed, SHORT_LENGTH)[0]}…`
    return { parts: [`${header}\n\n${text(snippet)}`], html: rich }
  }

  // Pieces of the raw body whose escaped form fits `size`. Escaping can lengthen a piece (`&` to five characters): such a
  // piece is cut again, raw, in proportion; the raw length shrinks each time, so this ends.
  const fit = (raw: string, size: number, rawSize = size): string[] => splitText(raw, rawSize).flatMap(piece => {
    const escaped = text(piece).length
    return escaped <= size ? [piece] : fit(piece, size, Math.max(1, Math.min(piece.length - 1, Math.floor(piece.length * size / escaped))))
  })
  const continued = (n: number) => `(lanjutan ${n})\n\n`
  const nextSize = PART_SIZE - continued(MAX_PARTS).length
  const [head, ...afterHead] = fit(body, PART_SIZE - header.length - 2)
  const rest = afterHead.length ? fit(afterHead.join('\n'), nextSize) : []
  if (rest.length < MAX_PARTS) {
    return { parts: [`${header}\n\n${text(head!)}`, ...rest.map((piece, i) => `${continued(i + 2)}${text(piece)}`)], html: rich }
  }
  const cutNote = '\n\n… (terpotong, baca selengkapnya di aplikasi)'
  const kept = rest.slice(0, MAX_PARTS - 2)
  const last = fit(rest[MAX_PARTS - 2]!, nextSize - cutNote.length)[0]!
  return {
    parts: [`${header}\n\n${text(head!)}`, ...kept.map((piece, i) => `${continued(i + 2)}${text(piece)}`), `${continued(MAX_PARTS)}${text(last)}${cutNote}`],
    html: rich,
  }
}

/**
 * Called by the mailbox's email handler, through `waitUntil`, after a message is stored and only when the matching rule
 * asks for it. Never throws: the message is already in the inbox, and a failure here must not fail the delivery. Logs
 * without the token or the mail's content.
 */
export async function forwardEmail(env: Cloudflare.Env, email: ForwardedEmail, style: TelegramStyle): Promise<void> {
  try {
    const target = await database(env).mailboxTelegramTarget(true)
    if (!target?.chatId) return
    const { parts, html } = formatEmail(email, style, target.appUrl)
    for (const part of parts) await sendText(target, part, html)
  } catch (error) {
    console.warn('mailbox-telegram: forwarding failed', email.id, error instanceof TelegramError ? error.message : 'unexpected error')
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
