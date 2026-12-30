// Telegram Bot API channel adapter + owner alert helper.
import type { AutoRow } from '../auto/decide'
import { OTHER_ATTACHMENT, type ChannelConfig, type IncomingAttachment, type IncomingMessage } from '../contract'
import { NOT_SET_UP } from './send-error'
import { ChannelRefusal, maskTelegramToken, sleepMs, throwIfRefused, type ChannelAdapter, type SendReplyInput } from './shared'

interface TelegramUser {
  id?: number | string
  first_name?: string
  last_name?: string
  username?: string
  is_bot?: boolean
}

interface TelegramUpdate {
  update_id?: number
  message?: {
    chat?: { id?: number | string; type?: string }
    from?: TelegramUser
    text?: string
    caption?: string
    voice?: { file_id?: string }
    audio?: { file_id?: string }
    photo?: { file_id?: string }[]
    sticker?: { emoji?: string }
    video?: object
    video_note?: object
    animation?: object
    document?: { file_name?: string }
    location?: { latitude?: number; longitude?: number }
    venue?: { title?: string }
    contact?: { first_name?: string; last_name?: string; phone_number?: string }
    poll?: { question?: string }
    dice?: object
    story?: object
    paid_media?: object
  }
  /** Someone pressed a button under a message of the bot. */
  callback_query?: {
    id?: string
    from?: TelegramUser
    data?: string
    /** Without its keyboard when the message is too old. */
    message?: {
      chat?: { id?: number | string; type?: string }
      reply_markup?: { inline_keyboard?: { text?: string; callback_data?: string }[][] }
    }
  }
}

const nameOf = (user: TelegramUser | undefined) =>
  [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim() || user?.username || undefined

/**
 * Every call to Telegram goes through here, because the bot token is part of the address: an error of `fetch` may repeat
 * that address, and it must not reach a log, the database, or the browser. The name stays (`TimeoutError`).
 */
async function telegramFetch(token: string, path: string, init: RequestInit, fetchImpl: typeof fetch): Promise<Response> {
  try {
    return await fetchImpl(`https://api.telegram.org${path}`, init)
  } catch (err) {
    const safe = new Error(withoutToken(err instanceof Error ? err.message : String(err), token))
    if (err instanceof Error) safe.name = err.name
    throw safe
  }
}
const withoutToken = (text: string, token: string) => text.replaceAll(token, '<TOKEN>').replace(/bot\d+(?::|%3A)[\w-]+/gi, 'bot<TOKEN>')

/** One Bot API method. Throws a `ChannelRefusal` when Telegram answers no, and another error when it cannot be reached. */
export async function telegramCall<T>(
  token: string, method: string, body: Record<string, unknown> = {}, timeoutMs = SEND_TIMEOUT_MS, fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const res = await telegramFetch(token, `/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  }, fetchImpl)
  await throwIfRefused(res, `Telegram ${method}`)
  return ((await res.json().catch(() => ({}))) as { result?: T }).result as T
}

const filePath = async (fileId: string, token: string, fetchImpl: typeof fetch) =>
  (await telegramCall<{ file_path?: string } | undefined>(token, 'getFile', { file_id: fileId }, ACKNOWLEDGE_TIMEOUT_MS, fetchImpl))?.file_path

/** The address of a voice note, without the token. Undefined when Telegram does not give one (a file over 20 MB). */
async function resolveTelegramFileUrl(fileId: string, token: string, fetchImpl: typeof fetch): Promise<string | undefined> {
  if (!token) return undefined
  const path = await filePath(fileId, token, fetchImpl).catch(() => undefined)
  return path && maskTelegramToken(`https://api.telegram.org/file/bot${token}/${path}`)
}

/** Downloads a voice note whose address was stored without the token. */
export const downloadTelegramFile = (maskedUrl: string, token: string, fetchImpl: typeof fetch = fetch) =>
  telegramFetch(token, new URL(maskedUrl).pathname.replace(/^\/file\/bot[^/]+\//, `/file/bot${token}/`), {}, fetchImpl)

/** The bytes of a photo that a customer sent. Null when Telegram no longer gives it to this bot. */
export async function telegramPhoto(fileId: string, token: string, fetchImpl: typeof fetch = fetch): Promise<ReadableStream | null> {
  const path = await filePath(fileId, token, fetchImpl).catch((err) => {
    if (err instanceof ChannelRefusal) return undefined
    throw err
  })
  if (!path) return null
  const res = await telegramFetch(token, `/file/bot${token}/${path}`, { signal: AbortSignal.timeout(SEND_TIMEOUT_MS) }, fetchImpl)
  return res.ok ? res.body : null
}

/** What a message holds besides text, in the words the Inbox shows. A service message (a pinned message, say) holds none. */
function attachmentOf(msg: NonNullable<TelegramUpdate['message']>): IncomingAttachment | undefined {
  const photoId = msg.photo?.at(-1)?.file_id
  if (msg.photo) return { what: 'foto', photoId }
  if (msg.sticker) return { what: 'stiker', detail: msg.sticker.emoji }
  // Before `document`, which Telegram adds to a GIF for old apps.
  if (msg.animation) return { what: 'GIF' }
  if (msg.video) return { what: 'video' }
  if (msg.video_note) return { what: 'pesan video' }
  if (msg.voice || msg.audio) return { what: 'pesan suara' }
  if (msg.document) return { what: 'dokumen', detail: msg.document.file_name }
  if (msg.location) return { what: 'lokasi', detail: [msg.venue?.title, `${msg.location.latitude}, ${msg.location.longitude}`].filter(Boolean).join(', ') }
  if (msg.contact) {
    return { what: 'kontak', detail: [msg.contact.first_name, msg.contact.last_name, msg.contact.phone_number].filter(Boolean).join(' ') }
  }
  if (msg.poll) return { what: 'polling', detail: msg.poll.question }
  if (msg.dice || msg.story || msg.paid_media) return { what: OTHER_ATTACHMENT }
  return undefined
}

export async function parseTelegramUpdate(
  body: unknown,
  cfg: Pick<ChannelConfig, 'telegramBotToken'>,
  fetchImpl: typeof fetch = fetch,
): Promise<IncomingMessage | null> {
  const update = body as TelegramUpdate
  const deliveryId = update?.update_id?.toString()
  const query = update?.callback_query
  if (query) {
    const chat = query.message?.chat
    if (!query.id || !chat?.id || chat.type !== 'private') return null
    const press = query.data ?? ''
    const button = query.message?.reply_markup?.inline_keyboard?.flat().find(b => b.callback_data === press)
    return {
      channel: 'telegram', channelUserId: String(chat.id), displayName: nameOf(query.from), press, pressId: query.id, deliveryId,
      text: button?.text?.replace(/^\d+\. /, '') || '(tombol menu)',
    }
  }
  const msg = update?.message
  if (!msg || !msg.chat?.id || msg.from?.is_bot) return null
  // Ignore group chats by default
  if (msg.chat.type && msg.chat.type !== 'private') return null

  const channelUserId = String(msg.chat.id)
  const displayName = nameOf(msg.from)
  const text = (msg.text ?? msg.caption ?? '').trim() || undefined

  const voiceId = msg.voice?.file_id ?? msg.audio?.file_id
  const audioUrl = voiceId && (await resolveTelegramFileUrl(voiceId, cfg.telegramBotToken, fetchImpl))
  const attachment = audioUrl ? undefined : attachmentOf(msg)

  if (!text && !audioUrl && !attachment) return null
  return { channel: 'telegram', channelUserId, displayName, text, audioUrl, attachment, deliveryId }
}

/** The id of a press on a button, also of one that is not taken in, such as in a group. */
export const telegramPressId = (body: unknown) => (body as TelegramUpdate)?.callback_query?.id

/**
 * Tells Telegram that a press arrived; until then the app shows a progress bar on the button. `notice` is shown to the
 * customer for a moment. A press that is too old is refused, which changes nothing: never throws.
 */
export async function acknowledgeTelegramPress(pressId: string, token: string, notice?: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    await telegramCall(token, 'answerCallbackQuery', { callback_query_id: pressId, text: notice }, ACKNOWLEDGE_TIMEOUT_MS, fetchImpl)
  } catch (err) {
    console.warn('[sapabot/telegram] press not acknowledged:', err)
  }
}

/** An alert to the owner that hangs must not hold up the answer to the customer. */
const SEND_TIMEOUT_MS = 15_000
/** Nothing depends on these calls, so they may not hold up what follows. */
const ACKNOWLEDGE_TIMEOUT_MS = 5_000

export async function sendTelegramText(
  chatId: string,
  text: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
  rows: AutoRow[] = [],
): Promise<void> {
  if (!token) throw new Error(NOT_SET_UP.telegram)
  await telegramCall(token, 'sendMessage', {
    chat_id: chatId, text,
    ...(rows.length > 0 && { reply_markup: { inline_keyboard: rows.map(row => [{ text: `${row.key}. ${row.label}`, callback_data: row.ref }]) } }),
  }, SEND_TIMEOUT_MS, fetchImpl)
}

export async function notifyOwnerTelegram(
  cfg: Pick<ChannelConfig, 'telegramBotToken' | 'ownerTelegramChatId'>,
  text: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!cfg.telegramBotToken || !cfg.ownerTelegramChatId) return false
  await sendTelegramText(cfg.ownerTelegramChatId, text, cfg.telegramBotToken, fetchImpl)
  return true
}

export const telegramAdapter: ChannelAdapter = {
  id: 'telegram',
  sendMenu: (chatId, { body, rows }, cfg, fetchImpl) => sendTelegramText(chatId, body, cfg.telegramBotToken, fetchImpl, rows),
  async sendReply(input: SendReplyInput, cfg: ChannelConfig, fetchImpl: typeof fetch = fetch) {
    for (let i = 0; i < input.chunks.length; i++) {
      const chunk = input.chunks[i]!.trim()
      if (!chunk) continue
      await sendTelegramText(input.channelUserId, chunk, cfg.telegramBotToken, fetchImpl)
      if (i < input.chunks.length - 1 && input.interChunkDelayMs) {
        await sleepMs(input.interChunkDelayMs)
      }
    }
  },
}
