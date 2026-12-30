// WhatsApp Cloud API (Meta) channel adapter + signed media proxy.
import { isWaUserId, OTHER_ATTACHMENT, type ChannelConfig, type IncomingAttachment, type IncomingMessage, type WaIdentityChange, type WaReport } from '../contract'
import { NOT_SET_UP, reportText } from './send-error'
import { hmacSha256Hex, sleepMs, throwIfRefused, timingSafeEqualStr, verifySha256Signature, type ChannelAdapter, type SendReplyInput } from './shared'
import { whatsAppMenu } from './whatsapp-menu'

const MEDIA_TTL_MS = 10 * 60 * 1000 // 10 minutes

/**
 * The only place that names Meta's version. v26.0 came on 2026-07-29 and has no end date yet: before raising it, read
 * https://developers.facebook.com/docs/graph-api/changelog/versions and the WhatsApp changelog for what each version changes.
 */
const GRAPH_API = 'https://graph.facebook.com/v26.0'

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
  const metaRes = await fetchImpl(`${GRAPH_API}/${encodeURIComponent(mediaId)}`, {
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
          video?: { caption?: string }
          document?: { filename?: string; caption?: string }
          location?: { latitude?: number; longitude?: number; name?: string }
          contacts?: Array<{ name?: { formatted_name?: string }; phones?: Array<{ phone?: string }> }>
          button?: { text?: string }
          interactive?: { button_reply?: { id?: string; title?: string }; list_reply?: { id?: string; title?: string } }
          /** For `type: 'system'`: the customer changed the phone number. */
          system?: { type?: string; wa_id?: string; user_id?: string; previous_user_id?: string }
        }>
        /** What became of messages this number sent. */
        statuses?: Array<{
          id?: string
          status?: string
          errors?: Array<{ code?: number; title?: string; error_data?: { details?: string } }>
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

/**
 * Reports about messages that Meta took earlier: only those that say that one arrived, or did not. `sent` says neither.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/reference/messages/status
 */
export function parseWhatsAppReports(body: unknown): WaReport[] {
  return ((body as WhatsAppWebhookPayload)?.entry ?? [])
    .flatMap(entry => entry.changes ?? [])
    .flatMap(change => change.value?.statuses ?? [])
    .flatMap(({ id, status, errors }): WaReport[] => {
      if (!id) return []
      if (status === 'delivered' || status === 'read' || status === 'played') return [{ waId: id, error: null }]
      if (status !== 'failed') return []
      const { code, title, error_data } = errors?.[0] ?? {}
      return [{ waId: id, error: reportText({ code, title, details: error_data?.details }) }]
    })
}

type WhatsAppMessage = NonNullable<NonNullable<NonNullable<NonNullable<WhatsAppWebhookPayload['entry']>[number]['changes']>[number]['value']>['messages']>[number]

/** What a message holds besides text, in the words the Inbox shows. Reactions and notices of WhatsApp itself hold none. */
function attachmentOf(m: WhatsAppMessage): IncomingAttachment | undefined {
  switch (m.type) {
    case 'image': return { what: 'foto' }
    case 'sticker': return { what: 'stiker' }
    case 'video': return { what: 'video' }
    case 'audio': return { what: 'pesan suara' }
    case 'document': return { what: 'dokumen', detail: m.document?.filename }
    case 'location': return { what: 'lokasi', detail: [m.location?.name, `${m.location?.latitude}, ${m.location?.longitude}`].filter(Boolean).join(', ') }
    case 'contacts': return { what: 'kontak', detail: m.contacts?.map(c => [c.name?.formatted_name, c.phones?.[0]?.phone].filter(Boolean).join(' ')).join('; ') }
    case 'order': case 'unsupported': return { what: OTHER_ATTACHMENT }
    default: return undefined
  }
}

/** What the bot gives its own menu buttons as id. */
const MENU_REF = /^(?:option|back|home):\d+$/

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
        const chosen = m.interactive?.button_reply ?? m.interactive?.list_reply
        // Any other id is of a message that this bot did not send as a menu: its title counts as text.
        const press = chosen?.id && MENU_REF.test(chosen.id) ? chosen.id : undefined
        const title = press ? chosen?.title?.replace(/^\d+\. /, '') || '(tombol menu)' : chosen?.title
        const text = (m.text?.body ?? m.image?.caption ?? m.video?.caption ?? m.document?.caption ?? m.button?.text ?? title)?.trim() || undefined

        const audioUrl = m.audio?.id && cfg.waAppSecret ? await signWhatsAppMediaUrl(m.audio.id, origin, cfg.waAppSecret) : undefined
        const attachment = audioUrl ? undefined : attachmentOf(m)

        if (!text && !audioUrl && !attachment) continue
        out.push({
          channel: 'whatsapp', channelUserId, waUserId: m.from_user_id, displayName, text, press, audioUrl, attachment,
          deliveryId: m.id, sentAt: Number(m.timestamp) * 1000 || undefined,
        })
      }
    }
  }
  return out
}

/** Sends one message, and returns Meta's id of it. `content` holds its type and what belongs to that type. */
async function sendWhatsApp(channelUserId: string, content: Record<string, unknown>, cfg: ChannelConfig, fetchImpl: typeof fetch = fetch): Promise<string | undefined> {
  if (!cfg.waPhoneNumberId || !cfg.waAccessToken) {
    throw new Error(NOT_SET_UP.whatsapp)
  }
  const res = await fetchImpl(`${GRAPH_API}/${encodeURIComponent(cfg.waPhoneNumberId)}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.waAccessToken}`,
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      // With a `to`, Meta ignores the `recipient`.
      ...(isWaUserId(channelUserId) ? { recipient: channelUserId } : { to: channelUserId }),
      ...content,
    }),
  })
  await throwIfRefused(res, 'WhatsApp Cloud API')
  // Meta took it: an answer that cannot be read must not make it a failed one.
  const answer = await res.json().catch(() => null) as { messages?: { id?: string }[] } | null
  return answer?.messages?.[0]?.id
}

export const whatsappAdapter: ChannelAdapter = {
  id: 'whatsapp',
  sendMenu: (channelUserId, menu, cfg, fetchImpl) =>
    sendWhatsApp(channelUserId, { type: 'interactive', interactive: whatsAppMenu(menu) }, cfg, fetchImpl),
  async sendReply(input: SendReplyInput, cfg: ChannelConfig, fetchImpl: typeof fetch = fetch) {
    const chunks = input.chunks.map(chunk => chunk.trim()).filter(Boolean)
    for (const [index, body] of chunks.entries()) {
      if (index > 0 && input.interChunkDelayMs) await sleepMs(input.interChunkDelayMs)
      const waId = await sendWhatsApp(input.channelUserId, { type: 'text', text: { body } }, cfg, fetchImpl)
      if (waId) await input.onSent?.(waId, index + 1, chunks.length)
    }
  },
}
