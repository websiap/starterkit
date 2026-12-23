// GOWA (aldinokemal/go-whatsapp-web-multidevice) channel adapter.
// Supports X-Webhook-Signature-256 anti-replay HMAC, X-Webhook-Request-Id dedupe,
// group filtering (@g.us), owner takeover detection (is_from_me), and device disconnect alerts.
import type { ChannelConfig, IncomingMessage } from '../contract'
import { sleepMs, verifySha256Signature, type ChannelAdapter, type SendReplyInput } from './shared'

export const GOWA_ALERT_EVENTS = new Set([
  'device.disconnected',
  'device.logged_out',
  'device.temporary_ban',
  'device.reachout_timelock',
])

export type ParsedGowaEvent =
  | { kind: 'ignore' }
  | { kind: 'message'; msg: IncomingMessage }
  | { kind: 'device_alert'; event: string; deviceId?: string; reason?: string }

/**
 * Verifies GOWA webhook HMAC signature.
 * Prefers `X-Webhook-Signature-256` (`<X-Webhook-Timestamp>.<rawBody>`) with anti-replay maxAgeSec;
 * falls back to `X-Hub-Signature-256` (`<rawBody>`) for older GOWA instances.
 */
export async function verifyGowaSignature(
  rawBody: string,
  headers: Pick<Headers, 'get'>,
  secret: string,
  opts: { maxAgeSeconds?: number; nowMs?: number } = {},
): Promise<boolean> {
  if (!secret) return false
  const ts = headers.get('x-webhook-timestamp')
  const freshSig = headers.get('x-webhook-signature-256')
  if (ts && freshSig) {
    const tsSec = Number(ts)
    const nowSec = (opts.nowMs ?? Date.now()) / 1000
    const maxAge = opts.maxAgeSeconds ?? 300
    if (!Number.isFinite(tsSec) || Math.abs(nowSec - tsSec) > maxAge) return false
    return verifySha256Signature(`${ts}.${rawBody}`, freshSig, secret)
  }
  const hubSig = headers.get('x-hub-signature-256')
  return verifySha256Signature(rawBody, hubSig, secret)
}

interface GowaWebhookBody {
  event?: string
  device_id?: string
  device_jid?: string
  payload?: {
    id?: string
    chat_id?: string
    from?: string
    from_name?: string
    sender_display_name?: string
    is_from_me?: boolean
    /** `api` for a message that was sent through GOWA's own API, so by this bot. */
    source?: string
    body?: string
    text?: string
    caption?: string
    message?: { text?: string; caption?: string }
    image?: { url?: string; caption?: string } | string
    audio?: { url?: string } | string
    reason?: string
  }
}

function normalizePhoneOrJid(raw: string): string {
  return raw.trim()
}

/** `requestId` is `X-Webhook-Request-Id`, which GOWA keeps when it delivers an event again. */
export function parseGowaEvent(body: unknown, requestId?: string): ParsedGowaEvent {
  const data = body as GowaWebhookBody
  const event = (data?.event ?? '').trim().toLowerCase()
  const payload = data?.payload

  if (GOWA_ALERT_EVENTS.has(event)) {
    return {
      kind: 'device_alert',
      event,
      deviceId: data.device_id || data.device_jid,
      reason: typeof payload?.reason === 'string' ? payload.reason : undefined,
    }
  }

  if (event !== 'message' || !payload || payload.source === 'api') return { kind: 'ignore' }

  const chatId = (payload.chat_id || payload.from || '').trim()
  if (!chatId) return { kind: 'ignore' }
  // Always ignore WhatsApp groups and newsletters/broadcasts
  if (chatId.endsWith('@g.us') || chatId.endsWith('@newsletter') || chatId.endsWith('@broadcast')) {
    return { kind: 'ignore' }
  }

  const channelUserId = normalizePhoneOrJid(chatId)
  const displayName = (payload.sender_display_name || payload.from_name || '').trim() || undefined
  const deliveryId = requestId || payload.id

  // Owner replied directly from phone/WA Web → trigger 1h takeover pause
  if (payload.is_from_me) {
    return {
      kind: 'message',
      msg: {
        channel: 'gowa',
        channelUserId,
        displayName,
        isOwnerMessage: true,
        deliveryId,
      },
    }
  }

  const imageObj = typeof payload.image === 'object' && payload.image ? payload.image : undefined
  const audioObj = typeof payload.audio === 'object' && payload.audio ? payload.audio : undefined
  const text =
    (
      payload.body ??
      payload.text ??
      payload.caption ??
      payload.message?.text ??
      payload.message?.caption ??
      imageObj?.caption ??
      ''
    ).trim() || undefined

  const audioUrl = audioObj?.url || (typeof payload.audio === 'string' && payload.audio.startsWith('http') ? payload.audio : undefined)
  const imageUrl = imageObj?.url || (typeof payload.image === 'string' && payload.image.startsWith('http') ? payload.image : undefined)

  if (!text && !audioUrl && !imageUrl) return { kind: 'ignore' }
  return {
    kind: 'message',
    msg: {
      channel: 'gowa',
      channelUserId,
      displayName,
      text,
      audioUrl,
      imageUrl,
      deliveryId,
    },
  }
}

export const gowaAdapter: ChannelAdapter = {
  id: 'gowa',
  async sendReply(input: SendReplyInput, cfg: ChannelConfig, fetchImpl: typeof fetch = fetch) {
    if (!cfg.gowaBaseUrl) throw new Error('GOWA Base URL belum diatur.')
    const endpoint = `${cfg.gowaBaseUrl.replace(/\/+$/, '')}/send/message`
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (cfg.gowaUsername || cfg.gowaPassword) {
      headers.Authorization = `Basic ${btoa(`${cfg.gowaUsername}:${cfg.gowaPassword}`)}`
    }
    if (cfg.gowaDeviceId) {
      headers['X-Device-Id'] = cfg.gowaDeviceId
    }

    for (let i = 0; i < input.chunks.length; i++) {
      const chunk = input.chunks[i]!.trim()
      if (!chunk) continue
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone: input.channelUserId, message: chunk }),
      })
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 200)
        throw new Error(`GOWA send/message HTTP ${res.status}: ${detail}`)
      }
      if (i < input.chunks.length - 1 && input.interChunkDelayMs) {
        await sleepMs(input.interChunkDelayMs)
      }
    }
  },
}
