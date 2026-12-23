// Telegram Bot API channel adapter + owner alert helper.
import type { AutoRow } from '../auto/decide'
import type { ChannelConfig, IncomingMessage } from '../contract'
import { maskTelegramToken, sleepMs, throwIfRefused, type ChannelAdapter, type SendReplyInput } from './shared'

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

async function resolveTelegramFileUrl(fileId: string, token: string, fetchImpl: typeof fetch): Promise<string | undefined> {
  if (!token || !fileId) return undefined
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`)
  if (!res.ok) return undefined
  const data = (await res.json()) as { ok?: boolean; result?: { file_path?: string } }
  const path = data.result?.file_path
  if (!path) return undefined
  return maskTelegramToken(`https://api.telegram.org/file/bot${token}/${path}`)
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

  let audioUrl: string | undefined
  let imageUrl: string | undefined

  const audioFileId = msg.voice?.file_id ?? msg.audio?.file_id
  if (audioFileId && cfg.telegramBotToken) {
    audioUrl = await resolveTelegramFileUrl(audioFileId, cfg.telegramBotToken, fetchImpl)
  }
  const largestPhoto = msg.photo && msg.photo.length > 0 ? msg.photo[msg.photo.length - 1] : undefined
  if (largestPhoto?.file_id && cfg.telegramBotToken) {
    imageUrl = await resolveTelegramFileUrl(largestPhoto.file_id, cfg.telegramBotToken, fetchImpl)
  }

  if (!text && !audioUrl && !imageUrl) return null
  return { channel: 'telegram', channelUserId, displayName, text, audioUrl, imageUrl, deliveryId }
}

/** The id of a press on a button, also of one that is not taken in, such as in a group. */
export const telegramPressId = (body: unknown) => (body as TelegramUpdate)?.callback_query?.id

/**
 * Tells Telegram that a press arrived; until then the app shows a progress bar on the button. `notice` is shown to the
 * customer for a moment. A press that is too old is refused, which changes nothing: never throws.
 */
export async function acknowledgeTelegramPress(pressId: string, token: string, notice?: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: pressId, text: notice }),
      signal: AbortSignal.timeout(ACKNOWLEDGE_TIMEOUT_MS),
    })
    await throwIfRefused(res, 'Telegram answerCallbackQuery')
  } catch (err) {
    console.warn('[sapabot/telegram] press not acknowledged:', err)
  }
}

/**
 * Whether the webhook leaves out presses on buttons: it was set with an `allowed_updates` that lacks them. Null when
 * Telegram does not say.
 */
export async function telegramMissesPresses(token: string, fetchImpl: typeof fetch = fetch): Promise<boolean | null> {
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/getWebhookInfo`, { signal: AbortSignal.timeout(ACKNOWLEDGE_TIMEOUT_MS) })
    const { result } = (await res.json()) as { result?: { url?: string; allowed_updates?: string[] } }
    if (!result?.url) return null
    const allowed = result.allowed_updates ?? []
    return allowed.length > 0 && !allowed.includes('callback_query')
  } catch {
    return null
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
  if (!token) throw new Error('Telegram Bot Token belum diatur.')
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId, text,
      ...(rows.length > 0 && { reply_markup: { inline_keyboard: rows.map(row => [{ text: `${row.key}. ${row.label}`, callback_data: row.ref }]) } }),
    }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  })
  await throwIfRefused(res, 'Telegram sendMessage')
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
