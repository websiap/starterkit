// Phase 3 messaging & notification integrations:
// telegram, whatsapp (Cloud API + GOWA), email (SMTP), slack, discord.
import { connect } from 'cloudflare:sockets'
import { isAddress } from '@/features/mail/contract'
import { compose } from '@/features/mail/mime'
import { openSmtp } from '@/features/mail/smtp'
import { isPlainObject } from '../contract'
import { assertSafeUrl } from './ssrf'
import type { AppDefinition, OperationContext, OperationResult } from './types'

async function readJson<T>(res: Response): Promise<Partial<T>> {
  return res.json<T>().catch(() => ({} as Partial<T>))
}

function requireCred(ctx: OperationContext, key: string, label: string): string {
  const val = ctx.credentials?.[key]
  if (typeof val !== 'string' || !val.trim()) {
    throw new Error(`Koneksi membutuhkan field "${label}".`)
  }
  return val.trim()
}

/* =========================================================================
 * 1. Telegram Bot (adapted from usecase/sapabot & usecase/server-manager)
 * ========================================================================= */

const telegramApp: AppDefinition = {
  key: 'telegram',
  name: 'Telegram Bot',
  description: 'Terima pesan masuk via webhook Telegram dan kirim pesan atau foto lewat Bot API.',
  category: 'integration',
  requiresConnection: true,
  authFields: [
    { key: 'botToken', label: 'Bot Token', type: 'string', required: true, placeholder: '123456:ABC-DEF…', description: 'Token dari @BotFather.' },
  ],
  triggers: [
    {
      key: 'newMessage',
      name: 'Pesan Masuk (Webhook)',
      description: 'Memicu alur saat bot menerima pesan baru. Daftarkan URL webhook alur ini lewat setWebhook Telegram.',
      type: 'trigger',
      triggerMode: 'webhook',
      fields: [
        { key: 'ignoreGroups', label: 'Abaikan pesan grup', type: 'boolean', defaultValue: false },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const body = ctx.request?.body
        if (!isPlainObject(body)) {
          return { kind: 'filtered', output: { ignored: true, reason: 'Payload bukan objek Telegram Update.' } }
        }
        const msg = (isPlainObject(body.message)
          ? body.message
          : isPlainObject(body.channel_post)
            ? body.channel_post
            : null) as Record<string, unknown> | null

        if (!msg) {
          return { kind: 'filtered', output: { ignored: true, reason: 'Update tidak berisi message.' } }
        }
        const chat = isPlainObject(msg.chat) ? msg.chat : {}
        const from = isPlainObject(msg.from) ? msg.from : {}
        const chatType = String(chat.type ?? 'private')
        if (ctx.parameters.ignoreGroups === true && (chatType === 'group' || chatType === 'supergroup')) {
          return { kind: 'filtered', output: { ignored: true, reason: 'Pesan grup diabaikan.' } }
        }
        const firstName = String(from.first_name ?? '')
        const lastName = String(from.last_name ?? '')
        return {
          kind: 'ok',
          output: {
            updateId: body.update_id ?? null,
            messageId: msg.message_id ?? null,
            chatId: chat.id ?? null,
            chatType,
            fromId: from.id ?? null,
            fromUsername: from.username ?? null,
            fromName: `${firstName} ${lastName}`.trim() || String(chat.title ?? ''),
            text: String(msg.text ?? msg.caption ?? ''),
            date: msg.date ?? null,
            raw: body,
          },
        }
      },
    },
  ],
  actions: [
    {
      key: 'sendMessage',
      name: 'Kirim Pesan',
      description: 'Kirim pesan teks ke chat atau grup Telegram.',
      type: 'action',
      fields: [
        { key: 'chatId', label: 'Chat ID', type: 'string', required: true, placeholder: '-1001234567890 atau {{trigger.chatId}}', supportsVariables: true },
        { key: 'text', label: 'Isi Pesan', type: 'text', required: true, supportsVariables: true },
        {
          key: 'parseMode',
          label: 'Format Teks',
          type: 'select',
          defaultValue: 'none',
          options: [
            { label: 'Teks biasa', value: 'none' },
            { label: 'HTML', value: 'HTML' },
            { label: 'MarkdownV2', value: 'MarkdownV2' },
          ],
        },
        { key: 'disableNotification', label: 'Kirim senyap', type: 'boolean', defaultValue: false },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const token = requireCred(ctx, 'botToken', 'Bot Token')
        const chatId = String(ctx.parameters.chatId ?? '').trim()
        const text = String(ctx.parameters.text ?? '')
        if (!chatId || !text) throw new Error('Chat ID dan Isi Pesan wajib diisi.')

        const payload: Record<string, unknown> = {
          chat_id: chatId,
          text,
          disable_notification: ctx.parameters.disableNotification === true,
        }
        if (ctx.parameters.parseMode && ctx.parameters.parseMode !== 'none') {
          payload.parse_mode = String(ctx.parameters.parseMode)
        }

        const res = await ctx.fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        const data = await readJson<{ ok: boolean; description: string; result: { message_id?: number; date?: number } }>(res)
        if (!res.ok || !data.ok) {
          throw new Error(`Telegram gagal (${res.status}): ${data.description ?? 'unknown error'}`)
        }
        return {
          kind: 'ok',
          output: {
            ok: true,
            messageId: data.result?.message_id ?? null,
            date: data.result?.date ?? null,
          },
        }
      },
    },
    {
      key: 'sendPhoto',
      name: 'Kirim Foto',
      description: 'Kirim gambar melalui URL publik ke chat Telegram.',
      type: 'action',
      fields: [
        { key: 'chatId', label: 'Chat ID', type: 'string', required: true, supportsVariables: true },
        { key: 'photoUrl', label: 'URL Foto', type: 'string', required: true, placeholder: 'https://…', supportsVariables: true },
        { key: 'caption', label: 'Keterangan (Caption)', type: 'text', supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const token = requireCred(ctx, 'botToken', 'Bot Token')
        const chatId = String(ctx.parameters.chatId ?? '').trim()
        const photo = assertSafeUrl(ctx.parameters.photoUrl).toString()
        if (!chatId) throw new Error('Chat ID wajib diisi.')

        const payload: Record<string, unknown> = { chat_id: chatId, photo }
        if (ctx.parameters.caption) payload.caption = String(ctx.parameters.caption)

        const res = await ctx.fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        const data = await readJson<{ ok: boolean; description: string; result: { message_id?: number } }>(res)
        if (!res.ok || !data.ok) {
          throw new Error(`Telegram sendPhoto gagal (${res.status}): ${data.description ?? 'unknown error'}`)
        }
        return { kind: 'ok', output: { ok: true, messageId: data.result?.message_id ?? null } }
      },
    },
  ],
}

/* =========================================================================
 * 2. WhatsApp — Meta Cloud API & GOWA (adapted from usecase/sapabot)
 * ========================================================================= */

/**
 * The only place that names Meta's version. v26.0 came on 2026-07-29 and has no end date yet: before raising it, read
 * https://developers.facebook.com/docs/graph-api/changelog/versions and the WhatsApp changelog for what each version changes.
 */
const GRAPH_API = 'https://graph.facebook.com/v26.0'

const whatsappApp: AppDefinition = {
  key: 'whatsapp',
  name: 'WhatsApp (Cloud / GOWA)',
  description: 'Terima dan kirim pesan WhatsApp lewat Meta Cloud API atau server GOWA self-hosted.',
  category: 'integration',
  requiresConnection: true,
  authFields: [
    { key: 'provider', label: 'Provider (cloud / gowa)', type: 'string', required: true, placeholder: 'cloud atau gowa' },
    { key: 'accessToken', label: 'Cloud API Access Token', type: 'string', placeholder: 'EAA… (khusus provider cloud)' },
    { key: 'phoneNumberId', label: 'Cloud Phone Number ID', type: 'string', placeholder: '1234567890 (khusus provider cloud)' },
    { key: 'gowaUrl', label: 'GOWA Base URL', type: 'string', placeholder: 'https://wa.example.com (khusus provider gowa)' },
    { key: 'gowaUsername', label: 'GOWA Username (opsional)', type: 'string' },
    { key: 'gowaPassword', label: 'GOWA Password (opsional)', type: 'string' },
  ],
  triggers: [
    {
      key: 'incomingMessage',
      name: 'Pesan Masuk (Webhook)',
      description: 'Otomatis membaca payload pesan masuk dari WhatsApp Cloud API maupun GOWA.',
      type: 'trigger',
      triggerMode: 'webhook',
      fields: [
        { key: 'ignoreGroups', label: 'Abaikan pesan grup', type: 'boolean', defaultValue: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const body = ctx.request?.body
        if (!isPlainObject(body)) {
          return { kind: 'filtered', output: { ignored: true, reason: 'Payload bukan objek JSON.' } }
        }

        // GOWA payload format: { event: 'message', payload: { id, from, chat_id, from_name, is_from_me, body } }
        if (isPlainObject(body.payload)) {
          const p = body.payload
          if (p.is_from_me === true) {
            return { kind: 'filtered', output: { ignored: true, reason: 'Pesan dari diri sendiri (is_from_me).' } }
          }
          const chatId = String(p.chat_id ?? p.from ?? '')
          if (ctx.parameters.ignoreGroups !== false && chatId.endsWith('@g.us')) {
            return { kind: 'filtered', output: { ignored: true, reason: 'Pesan grup diabaikan.' } }
          }
          const text = String(p.body ?? '')
          if (!text) return { kind: 'filtered', output: { ignored: true, reason: 'Bukan pesan teks.' } }
          return {
            kind: 'ok',
            output: {
              provider: 'gowa',
              messageId: String(p.id ?? ''),
              from: String(p.from ?? chatId).replace(/@.*/, ''),
              chatId,
              senderName: String(p.from_name ?? p.sender_display_name ?? ''),
              text,
              raw: body,
            },
          }
        }

        // Meta Cloud API format: { entry: [{ changes: [{ value: { messages: [...], contacts: [...] } }] }] }
        const entries = Array.isArray(body.entry) ? body.entry : []
        const firstEntry = isPlainObject(entries[0]) ? entries[0] : null
        const changes = firstEntry && Array.isArray(firstEntry.changes) ? firstEntry.changes : []
        const firstChange = isPlainObject(changes[0]) ? changes[0] : null
        const value = firstChange && isPlainObject(firstChange.value) ? firstChange.value : null
        const messages = value && Array.isArray(value.messages) ? value.messages : []
        const msg = isPlainObject(messages[0]) ? messages[0] : null
        if (!msg) {
          return { kind: 'filtered', output: { ignored: true, reason: 'Tidak ada pesan baru pada webhook.' } }
        }
        const contacts = value && Array.isArray(value.contacts) ? value.contacts : []
        const contact = isPlainObject(contacts[0]) ? contacts[0] : null
        const profile = contact && isPlainObject(contact.profile) ? contact.profile : null
        const textObj = isPlainObject(msg.text) ? msg.text : null
        return {
          kind: 'ok',
          output: {
            provider: 'cloud',
            messageId: String(msg.id ?? ''),
            from: String(msg.from ?? ''),
            chatId: String(msg.from ?? ''),
            senderName: String(profile?.name ?? ''),
            text: String(textObj?.body ?? ''),
            type: String(msg.type ?? 'text'),
            raw: body,
          },
        }
      },
    },
  ],
  actions: [
    {
      key: 'sendMessage',
      name: 'Kirim Pesan WhatsApp',
      description: 'Kirim pesan teks ke nomor tujuan melalui Cloud API atau GOWA sesuai koneksi.',
      type: 'action',
      fields: [
        { key: 'to', label: 'Nomor Tujuan (format 628…)', type: 'string', required: true, placeholder: '6281234567890 atau {{trigger.from}}', supportsVariables: true },
        { key: 'text', label: 'Isi Pesan', type: 'text', required: true, supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const provider = String(ctx.credentials?.provider ?? 'cloud').toLowerCase().trim()
        const to = String(ctx.parameters.to ?? '').trim()
        const text = String(ctx.parameters.text ?? '')
        if (!to || !text) throw new Error('Nomor tujuan dan isi pesan wajib diisi.')

        if (provider === 'gowa') {
          const base = assertSafeUrl(requireCred(ctx, 'gowaUrl', 'GOWA Base URL')).toString().replace(/\/+$/, '')
          const headers: Record<string, string> = { 'Content-Type': 'application/json' }
          const u = typeof ctx.credentials?.gowaUsername === 'string' ? ctx.credentials.gowaUsername : ''
          const p = typeof ctx.credentials?.gowaPassword === 'string' ? ctx.credentials.gowaPassword : ''
          if (u) headers.Authorization = `Basic ${btoa(`${u}:${p}`)}`
          const phone = to.includes('@') ? to : `${to.replace(/^\+/, '')}@s.whatsapp.net`
          const res = await ctx.fetch(`${base}/send/message`, {
            method: 'POST',
            headers,
            body: JSON.stringify({ phone, message: text }),
            signal: AbortSignal.timeout(ctx.httpTimeoutMs),
          })
          const body = await res.json<Record<string, unknown>>().catch(() => ({}))
          if (!res.ok) throw new Error(`GOWA gagal (${res.status}): ${JSON.stringify(body).slice(0, 200)}`)
          return { kind: 'ok', output: { ok: true, provider: 'gowa', response: body } }
        }

        // Default: Meta WhatsApp Cloud API
        const token = requireCred(ctx, 'accessToken', 'Cloud API Access Token')
        const phoneNumberId = requireCred(ctx, 'phoneNumberId', 'Cloud Phone Number ID')
        const cleanTo = to.replace(/[^0-9]/g, '')
        const res = await ctx.fetch(`${GRAPH_API}/${encodeURIComponent(phoneNumberId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: cleanTo,
            type: 'text',
            text: { body: text },
          }),
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        const data = await readJson<{ messages: { id?: string }[]; error: { message?: string } }>(res)
        if (!res.ok) throw new Error(`WhatsApp Cloud gagal (${res.status}): ${data.error?.message ?? 'unknown error'}`)
        return {
          kind: 'ok',
          output: { ok: true, provider: 'cloud', messageId: data.messages?.[0]?.id ?? null },
        }
      },
    },
  ],
}

/* =========================================================================
 * 3. Email (SMTP — reuses starter's cloudflare:sockets SMTP client)
 * ========================================================================= */

const emailApp: AppDefinition = {
  key: 'email',
  name: 'Email (SMTP)',
  description: 'Kirim email lewat server SMTP aplikasi atau koneksi SMTP kustom (port 465/587).',
  category: 'integration',
  requiresConnection: false,
  authFields: [
    { key: 'host', label: 'Host SMTP', type: 'string', required: true, placeholder: 'smtp.example.com' },
    { key: 'port', label: 'Port (465 atau 587)', type: 'string', required: true, placeholder: '465' },
    { key: 'security', label: 'Keamanan (tls / starttls)', type: 'string', required: true, placeholder: 'tls' },
    { key: 'username', label: 'Username SMTP', type: 'string', required: true },
    { key: 'password', label: 'Password SMTP', type: 'string', required: true },
    { key: 'fromAddress', label: 'Alamat Pengirim', type: 'string', required: true, placeholder: 'noreply@example.com' },
    { key: 'fromName', label: 'Nama Pengirim (opsional)', type: 'string' },
  ],
  triggers: [],
  actions: [
    {
      key: 'sendEmail',
      name: 'Kirim Email',
      description: 'Kirim email teks atau HTML. Tanpa koneksi akan memakai Pengaturan > Email (SMTP) aplikasi.',
      type: 'action',
      fields: [
        { key: 'to', label: 'Alamat Tujuan', type: 'string', required: true, placeholder: 'pelanggan@contoh.id', supportsVariables: true },
        { key: 'subject', label: 'Subjek', type: 'string', required: true, supportsVariables: true },
        { key: 'text', label: 'Isi Teks', type: 'text', required: true, supportsVariables: true },
        { key: 'html', label: 'Isi HTML (opsional)', type: 'text', supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const to = String(ctx.parameters.to ?? '').trim()
        const subject = String(ctx.parameters.subject ?? '').trim()
        const text = String(ctx.parameters.text ?? '')
        const html = typeof ctx.parameters.html === 'string' && ctx.parameters.html.trim() ? ctx.parameters.html : null
        if (!isAddress(to)) throw new Error('Alamat email tujuan tidak valid.')
        if (!subject || !text) throw new Error('Subjek dan isi email wajib diisi.')

        // Custom SMTP connection attached
        if (ctx.credentials) {
          const host = requireCred(ctx, 'host', 'Host SMTP')
          const port = Number(ctx.credentials.port ?? 465)
          if (port === 25) throw new Error('Port 25 diblokir Cloudflare Workers. Gunakan 465 atau 587.')
          const security = String(ctx.credentials.security ?? 'tls') === 'starttls' ? 'starttls' : 'tls'
          const username = String(ctx.credentials.username ?? '')
          const password = String(ctx.credentials.password ?? '')
          const fromAddress = requireCred(ctx, 'fromAddress', 'Alamat Pengirim')
          const fromName = typeof ctx.credentials.fromName === 'string' ? ctx.credentials.fromName : undefined

          const session = await openSmtp(
            { host, port, security, username, password, clientName: fromAddress.split('@')[1] ?? 'flowkit' },
            connect,
            ctx.httpTimeoutMs,
          )
          try {
            const data = compose({ from: { address: fromAddress, name: fromName }, to, subject, text, html })
            const reply = await session.send({ from: fromAddress, to, data })
            return { kind: 'ok', output: { ok: true, mode: 'custom_smtp', to, reply } }
          } finally {
            await session.close()
          }
        }

        // Fallback: starter app SMTP outbox
        if (!ctx.sendAppMail) throw new Error('Pengirim email aplikasi tidak tersedia.')
        const report = await ctx.sendAppMail({ to, subject, text, html })
        return { kind: 'ok', output: { ok: true, mode: 'app_smtp', to, ...report } }
      },
    },
  ],
}

/* =========================================================================
 * 4. Slack
 * ========================================================================= */

const slackApp: AppDefinition = {
  key: 'slack',
  name: 'Slack',
  description: 'Kirim notifikasi ke channel Slack lewat Incoming Webhook atau Bot Token.',
  category: 'integration',
  requiresConnection: false,
  authFields: [
    { key: 'botToken', label: 'Bot User OAuth Token', type: 'string', required: true, placeholder: 'xoxb-…' },
  ],
  triggers: [],
  actions: [
    {
      key: 'sendWebhookMessage',
      name: 'Kirim via Incoming Webhook',
      description: 'Kirim pesan cepat ke URL Incoming Webhook Slack (tidak butuh koneksi).',
      type: 'action',
      fields: [
        { key: 'webhookUrl', label: 'Webhook URL', type: 'string', required: true, placeholder: 'https://hooks.slack.com/services/…', supportsVariables: true },
        { key: 'text', label: 'Pesan', type: 'text', required: true, supportsVariables: true },
        { key: 'username', label: 'Nama Bot (opsional)', type: 'string', supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const url = assertSafeUrl(ctx.parameters.webhookUrl).toString()
        const text = String(ctx.parameters.text ?? '')
        if (!text) throw new Error('Pesan Slack wajib diisi.')
        const payload: Record<string, unknown> = { text }
        if (ctx.parameters.username) payload.username = String(ctx.parameters.username)

        const res = await ctx.fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        const respText = await res.text()
        if (!res.ok) throw new Error(`Slack webhook gagal (${res.status}): ${respText.slice(0, 200)}`)
        return { kind: 'ok', output: { ok: true, status: res.status, response: respText } }
      },
    },
    {
      key: 'sendChannelMessage',
      name: 'Kirim ke Channel (Bot Token)',
      description: 'Kirim pesan ke channel Slack memakai koneksi Bot Token (chat.postMessage).',
      type: 'action',
      fields: [
        { key: 'channel', label: 'Channel ID / Nama', type: 'string', required: true, placeholder: 'C01234567 atau #general', supportsVariables: true },
        { key: 'text', label: 'Pesan', type: 'text', required: true, supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const token = requireCred(ctx, 'botToken', 'Bot User OAuth Token')
        const channel = String(ctx.parameters.channel ?? '').trim()
        const text = String(ctx.parameters.text ?? '')
        if (!channel || !text) throw new Error('Channel dan pesan wajib diisi.')
        const res = await ctx.fetch('https://slack.com/api/chat.postMessage', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ channel, text }),
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        const data = await readJson<{ ok: boolean; ts: string; channel: string; error: string }>(res)
        if (!res.ok || !data.ok) throw new Error(`Slack API gagal: ${data.error ?? res.status}`)
        return { kind: 'ok', output: { ok: true, ts: data.ts ?? null, channel: data.channel ?? channel } }
      },
    },
  ],
}

/* =========================================================================
 * 5. Discord
 * ========================================================================= */

const discordApp: AppDefinition = {
  key: 'discord',
  name: 'Discord',
  description: 'Kirim pesan ke channel Discord menggunakan Webhook URL.',
  category: 'integration',
  requiresConnection: false,
  authFields: [],
  triggers: [],
  actions: [
    {
      key: 'sendWebhookMessage',
      name: 'Kirim Pesan Webhook',
      description: 'Kirim pesan teks ke channel Discord melalui Webhook URL.',
      type: 'action',
      fields: [
        { key: 'webhookUrl', label: 'Discord Webhook URL', type: 'string', required: true, placeholder: 'https://discord.com/api/webhooks/…', supportsVariables: true },
        { key: 'content', label: 'Isi Pesan', type: 'text', required: true, supportsVariables: true },
        { key: 'username', label: 'Nama Pengirim (opsional)', type: 'string', supportsVariables: true },
      ],
      async run(ctx: OperationContext): Promise<OperationResult> {
        const url = assertSafeUrl(ctx.parameters.webhookUrl).toString()
        const content = String(ctx.parameters.content ?? '')
        if (!content) throw new Error('Isi pesan Discord wajib diisi.')
        const payload: Record<string, unknown> = { content }
        if (ctx.parameters.username) payload.username = String(ctx.parameters.username)

        const res = await ctx.fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(ctx.httpTimeoutMs),
        })
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          throw new Error(`Discord webhook gagal (${res.status}): ${text.slice(0, 200)}`)
        }
        return { kind: 'ok', output: { ok: true, status: res.status } }
      },
    },
  ],
}

export const MESSAGING_APPS: readonly AppDefinition[] = [
  telegramApp,
  whatsappApp,
  emailApp,
  slackApp,
  discordApp,
]
