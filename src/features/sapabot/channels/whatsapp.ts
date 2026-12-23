// WhatsApp Cloud API (Meta) channel adapter + signed media proxy.
import { isWaUserId, type ChannelConfig, type IncomingMessage, type WaIdentityChange } from '../contract'
import { hmacSha256Hex, sleepMs, timingSafeEqualStr, verifySha256Signature, type ChannelAdapter, type SendReplyInput } from './shared'

const MEDIA_TTL_MS = 10 * 60 * 1000 // 10 minutes

export function verifyWhatsAppSignature(rawBody: string, sigHeader: string | null | undefined, appSecret: string) {
  return verifySha256Signature(rawBody, sigHeader, appSecret)
}

export async function signWhatsAppMediaUrl(mediaId: string, origin: string, appSecret: string, now = Date.now()): Promise<string> {
  const exp = String(now + MEDIA_TTL_MS)
  const sig = await hmacSha256Hex(appSecret, `${mediaId}:${exp}`)
  return `${origin.replace(/\/+$/, '')}/api/webhooks/whatsapp/media/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${sig}`
}

export async function serveWhatsAppMedia(
  mediaId: string,
  exp: string | null,
  sig: string | null,
  cfg: Pick<ChannelConfig, 'waAppSecret' | 'waAccessToken'>,
  fetchImpl: typeof fetch = fetch,
  now = Date.now(),
): Promise<Response> {
  if (!cfg.waAppSecret || !cfg.waAccessToken || !exp || !sig) {
    return new Response('forbidden', { status: 403 })
  }
  const expNum = Number(exp)
  if (!Number.isFinite(expNum) || expNum < now) {
    return new Response('expired', { status: 403 })
  }
  const expected = await hmacSha256Hex(cfg.waAppSecret, `${mediaId}:${exp}`)
  if (!timingSafeEqualStr(expected, sig)) {
    return new Response('bad signature', { status: 403 })
  }

  // Step 1: resolve media URL from Meta Graph API
  const metaRes = await fetchImpl(`https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}`, {
    headers: { Authorization: `Bearer ${cfg.waAccessToken}` },
  })
  if (!metaRes.ok) return new Response('media lookup failed', { status: 502 })
  const meta = (await metaRes.json()) as { url?: string; mime_type?: string }
  if (!meta.url) return new Response('media url missing', { status: 404 })

  // Step 2: stream media bytes
  const fileRes = await fetchImpl(meta.url, {
    headers: { Authorization: `Bearer ${cfg.waAccessToken}` },
  })
  if (!fileRes.ok) return new Response('media download failed', { status: 502 })
  return new Response(fileRes.body, {
    status: 200,
    headers: { 'Content-Type': meta.mime_type ?? fileRes.headers.get('content-type') ?? 'application/octet-stream' },
  })
}

interface WhatsAppWebhookPayload {
  entry?: Array<{
    changes?: Array<{
      value?: {
        /** `wa_id`, like `from` below, is left out when the customer hides the phone number. */
        contacts?: Array<{ wa_id?: string; user_id?: string; profile?: { name?: string; username?: string } }>
        messages?: Array<{
          from?: string
          /** The business-scoped user id: always there, with or without a phone number. */
          from_user_id?: string
          id?: string
          /** Seconds since 1970, as text. */
          timestamp?: string
          type?: string
          text?: { body?: string }
          audio?: { id?: string }
          image?: { id?: string; caption?: string }
          button?: { text?: string }
          interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } }
          /** For `type: 'system'`: the customer changed the phone number. */
          system?: { type?: string; wa_id?: string; user_id?: string; previous_user_id?: string }
        }>
      }
    }>
  }>
}

/** Customers who changed their phone number. Meta sends this as a message of its own, for which nothing is stored or answered. */
export function parseWhatsAppIdentityChanges(body: unknown): WaIdentityChange[] {
  return ((body as WhatsAppWebhookPayload)?.entry ?? [])
    .flatMap(entry => entry.changes ?? [])
    .flatMap(change => change.value?.messages ?? [])
    .flatMap(({ type, from, system }) =>
      type === 'system' && system?.user_id && (system.type === 'user_changed_number' || system.type === 'user_changed_user_id')
        ? [{ oldPhone: from, oldUserId: system.previous_user_id, newPhone: system.wa_id, newUserId: system.user_id }]
        : [],
    )
}

export async function parseWhatsAppEvents(
  body: unknown,
  cfg: Pick<ChannelConfig, 'waAppSecret'>,
  origin: string,
): Promise<IncomingMessage[]> {
  const payload = body as WhatsAppWebhookPayload
  const out: IncomingMessage[] = []

  for (const entry of payload?.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const val = change.value
      if (!val?.messages) continue
      const names = new Map<string, string>()
      for (const contact of val.contacts ?? []) {
        const { name, username } = contact.profile ?? {}
        const shown = name || (username && `@${username}`)
        for (const id of [contact.wa_id, contact.user_id]) if (id && shown) names.set(id, shown)
      }

      for (const m of val.messages) {
        const channelUserId = m.from || m.from_user_id
        if (!channelUserId) continue
        const displayName = names.get(channelUserId)
        let text =
          m.text?.body ??
          m.image?.caption ??
          m.button?.text ??
          m.interactive?.button_reply?.title ??
          m.interactive?.list_reply?.title
        text = text?.trim() || undefined

        let audioUrl: string | undefined
        let imageUrl: string | undefined
        if (m.audio?.id && cfg.waAppSecret) {
          audioUrl = await signWhatsAppMediaUrl(m.audio.id, origin, cfg.waAppSecret)
        }
        if (m.image?.id && cfg.waAppSecret) {
          imageUrl = await signWhatsAppMediaUrl(m.image.id, origin, cfg.waAppSecret)
        }

        if (!text && !audioUrl && !imageUrl) continue
        out.push({
          channel: 'whatsapp', channelUserId, waUserId: m.from_user_id, displayName, text, audioUrl, imageUrl,
          deliveryId: m.id, sentAt: Number(m.timestamp) * 1000 || undefined,
        })
      }
    }
  }
  return out
}

export const whatsappAdapter: ChannelAdapter = {
  id: 'whatsapp',
  async sendReply(input: SendReplyInput, cfg: ChannelConfig, fetchImpl: typeof fetch = fetch) {
    if (!cfg.waPhoneNumberId || !cfg.waAccessToken) {
      throw new Error('Kredensial WhatsApp Cloud API belum lengkap.')
    }
    const endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(cfg.waPhoneNumberId)}/messages`
    for (let i = 0; i < input.chunks.length; i++) {
      const chunk = input.chunks[i]!.trim()
      if (!chunk) continue
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.waAccessToken}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          // With a `to`, Meta ignores the `recipient`.
          ...(isWaUserId(input.channelUserId) ? { recipient: input.channelUserId } : { to: input.channelUserId }),
          type: 'text',
          text: { body: chunk },
        }),
      })
      if (!res.ok) {
        const detail = (await res.text().catch(() => '')).slice(0, 200)
        throw new Error(`WhatsApp Cloud API HTTP ${res.status}: ${detail}`)
      }
      if (i < input.chunks.length - 1 && input.interChunkDelayMs) {
        await sleepMs(input.interChunkDelayMs)
      }
    }
  },
}
