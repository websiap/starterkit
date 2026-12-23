// Telegram Bot API channel adapter + owner alert helper.
import type { ChannelConfig, IncomingMessage } from '../contract'
import { maskTelegramToken, sleepMs, type ChannelAdapter, type SendReplyInput } from './shared'

interface TelegramUpdate {
  update_id?: number
  message?: {
    chat?: { id?: number | string; type?: string }
    from?: { id?: number | string; first_name?: string; last_name?: string; username?: string; is_bot?: boolean }
    text?: string
    caption?: string
    voice?: { file_id?: string }
    audio?: { file_id?: string }
    photo?: { file_id?: string }[]
  }
}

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
  const msg = update?.message
  if (!msg || !msg.chat?.id || msg.from?.is_bot) return null
  // Ignore group chats by default
  if (msg.chat.type && msg.chat.type !== 'private') return null

  const channelUserId = String(msg.chat.id)
  const fullName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ').trim()
  const displayName = fullName || msg.from?.username || undefined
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
  return { channel: 'telegram', channelUserId, displayName, text, audioUrl, imageUrl, deliveryId: update.update_id?.toString() }
}

/** An alert to the owner that hangs must not hold up the answer to the customer. */
const SEND_TIMEOUT_MS = 15_000

export async function sendTelegramText(
  chatId: string,
  text: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!token) throw new Error('Telegram Bot Token belum diatur.')
  const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  })
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200)
    throw new Error(`Telegram sendMessage HTTP ${res.status}: ${detail}`)
  }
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
