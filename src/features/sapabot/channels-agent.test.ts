import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { executeTool } from './agent/tools'
import { parseGowaEvent, verifyGowaSignature } from './channels/gowa'
import { hmacSha256Hex, maskTelegramToken } from './channels/shared'
import { parseTelegramUpdate } from './channels/telegram'
import { parseWhatsAppEvents, serveWhatsAppMedia, signWhatsAppMediaUrl, verifyWhatsAppSignature, whatsappAdapter } from './channels/whatsapp'
import type { ChannelConfig } from './contract'
import { chunkReply } from './replies/chunker'
import { resolveDateInput } from './time/resolveDate'

describe('sapabot reply chunker & natural date resolver', () => {
  it('chunks multi-paragraph replies cleanly up to maxChunks', () => {
    expect(chunkReply('Satu paragraf saja.', 3)).toEqual(['Satu paragraf saja.'])
    expect(chunkReply('P1\n\nP2\n\nP3\n\nP4', 3)).toEqual(['P1', 'P2', 'P3\n\nP4'])
    expect(chunkReply('P1\n\nP2', 1)).toEqual(['P1\n\nP2'])
  })

  it('resolves Indonesian and English relative dates accurately', () => {
    // Fixed Wednesday: 2026-12-16 05:00 UTC = 12:00 WIB
    const fixedNow = Date.UTC(2026, 11, 16, 5, 0, 0)
    expect(resolveDateInput('hari ini', { timeZone: 'Asia/Jakarta', now: fixedNow })).toEqual({
      ok: true,
      date: '2026-12-16',
      weekday: 'Rabu',
    })
    expect(resolveDateInput('besok', { timeZone: 'Asia/Jakarta', now: fixedNow })).toEqual({
      ok: true,
      date: '2026-12-17',
      weekday: 'Kamis',
    })
    expect(resolveDateInput('lusa', { timeZone: 'Asia/Jakarta', now: fixedNow })).toEqual({
      ok: true,
      date: '2026-12-18',
      weekday: 'Jumat',
    })
    expect(resolveDateInput('selasa depan', { timeZone: 'Asia/Jakarta', now: fixedNow })).toEqual({
      ok: true,
      date: '2026-12-22',
      weekday: 'Selasa',
    })
    expect(resolveDateInput('2026-12-25', { timeZone: 'Asia/Jakarta', now: fixedNow })).toEqual({
      ok: true,
      date: '2026-12-25',
      weekday: 'Jumat',
    })
  })
})

describe('sapabot channel adapters (Telegram, WhatsApp Cloud, GOWA)', () => {
  it('masks Telegram tokens and parses private updates while ignoring groups', async () => {
    const masked = maskTelegramToken('https://api.telegram.org/file/bot12345:SECRET/voice/file_1.oga')
    expect(masked).toBe('https://api.telegram.org/file/bot<TELEGRAM_TOKEN>/voice/file_1.oga')

    const priv = await parseTelegramUpdate(
      { message: { chat: { id: 999, type: 'private' }, from: { first_name: 'Budi' }, text: 'Halo' } },
      { telegramBotToken: '' },
    )
    expect(priv).toEqual({
      channel: 'telegram',
      channelUserId: '999',
      displayName: 'Budi',
      text: 'Halo',
      audioUrl: undefined,
      attachment: undefined,
    })

    const grp = await parseTelegramUpdate(
      { message: { chat: { id: -100, type: 'group' }, from: { first_name: 'Budi' }, text: 'Halo grup' } },
      { telegramBotToken: '' },
    )
    expect(grp).toBeNull()
  })

  it('verifies WhatsApp Cloud HMAC signatures and parses text/media events', async () => {
    const secret = 'wa-app-secret'
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ wa_id: '628123456789', profile: { name: 'Siti' } }],
                messages: [{ from: '628123456789', type: 'text', text: { body: 'Ada stok kopi?' } }],
              },
            },
          ],
        },
      ],
    })
    const sig = `sha256=${await hmacSha256Hex(secret, payload)}`
    expect(await verifyWhatsAppSignature(payload, sig, secret)).toBe(true)
    expect(await verifyWhatsAppSignature(payload, 'sha256=deadbeef', secret)).toBe(false)

    const events = await parseWhatsAppEvents(JSON.parse(payload), { waAppSecret: secret }, 'https://bot.example.com')
    expect(events).toHaveLength(1)
    expect(events[0]?.displayName).toBe('Siti')
    expect(events[0]?.text).toBe('Ada stok kopi?')

    const mediaUrl = await signWhatsAppMediaUrl('media-123', 'https://bot.example.com', secret, 1_700_000_000_000)
    expect(mediaUrl).toContain('/api/webhooks/whatsapp/media/media-123?')
  })

  it('calls one Graph API version that Meta still serves, for texts, menus, and media', async () => {
    const asked: string[] = []
    const fetchImpl = (async (input: RequestInfo | URL) => {
      asked.push(String(input))
      return String(input).startsWith('https://graph.facebook.com/') ? Response.json({ url: 'https://media.example.com/1' }) : new Response('audio')
    }) as typeof fetch
    const cfg = { waPhoneNumberId: '1', waAccessToken: 'token', waAppSecret: 'secret' } as ChannelConfig
    await whatsappAdapter.sendReply({ channel: 'whatsapp', channelUserId: '628', chunks: ['Halo'] }, cfg, fetchImpl)
    await whatsappAdapter.sendMenu!('628', { body: 'Pilih', rows: [{ key: '1', label: 'Kopi', ref: 'option:1' }] }, cfg, fetchImpl)
    const address = new URL(await signWhatsAppMediaUrl('77', 'https://bot.example.com', 'secret'))
    const media = await serveWhatsAppMedia('77', address.searchParams.get('exp'), address.searchParams.get('sig'), cfg, fetchImpl)
    expect(await media.text()).toBe('audio')
    // v21.0 ends on 2027-01-21, v22.0 on 2027-05-20.
    expect(asked).toEqual([
      'https://graph.facebook.com/v26.0/1/messages', 'https://graph.facebook.com/v26.0/1/messages', 'https://graph.facebook.com/v26.0/77', 'https://media.example.com/1',
    ])
  })

  it('verifies GOWA anti-replay HMAC, ignores groups, detects is_from_me takeover & device alerts', async () => {
    const secret = 'gowa-secret-key'
    const raw = JSON.stringify({
      event: 'message',
      device_id: 'toko_1',
      payload: {
        chat_id: '628111222333@s.whatsapp.net',
        from: '628111222333@s.whatsapp.net',
        sender_display_name: 'Andi',
        body: 'Mau pesan 2 bungkus',
      },
    })
    const nowSec = Math.floor(Date.now() / 1000)
    const freshSig = `sha256=${await hmacSha256Hex(secret, `${nowSec}.${raw}`)}`
    const goodHeaders = new Headers({
      'x-webhook-timestamp': String(nowSec),
      'x-webhook-signature-256': freshSig,
    })
    expect(await verifyGowaSignature(raw, goodHeaders, secret)).toBe(true)

    // Expired timestamp rejected (anti-replay)
    const oldTs = nowSec - 600
    const oldSig = `sha256=${await hmacSha256Hex(secret, `${oldTs}.${raw}`)}`
    const expiredHeaders = new Headers({
      'x-webhook-timestamp': String(oldTs),
      'x-webhook-signature-256': oldSig,
    })
    expect(await verifyGowaSignature(raw, expiredHeaders, secret)).toBe(false)

    // Message parsing
    const parsed = parseGowaEvent(JSON.parse(raw))
    expect(parsed.kind).toBe('message')
    if (parsed.kind === 'message') {
      expect(parsed.msg.channel).toBe('gowa')
      expect(parsed.msg.displayName).toBe('Andi')
      expect(parsed.msg.text).toBe('Mau pesan 2 bungkus')
    }

    // Group ignored
    expect(
      parseGowaEvent({
        event: 'message',
        payload: { chat_id: '120363000@g.us', body: 'Halo grup' },
      }),
    ).toEqual({ kind: 'ignore' })

    // Owner replied from phone (is_from_me) → isOwnerMessage
    const ownerEvt = parseGowaEvent({
      event: 'message',
      payload: { chat_id: '628111222333@s.whatsapp.net', is_from_me: true, body: 'Siap kak saya bantu' },
    })
    expect(ownerEvt.kind).toBe('message')
    if (ownerEvt.kind === 'message') {
      expect(ownerEvt.msg.isOwnerMessage).toBe(true)
    }

    // Device disconnect alert
    const alertEvt = parseGowaEvent({
      event: 'device.disconnected',
      device_id: 'toko_1',
      payload: { reason: 'logged_out' },
    })
    expect(alertEvt).toEqual({ kind: 'device_alert', event: 'device.disconnected', deviceId: 'toko_1', reason: 'logged_out' })
  })
})

describe('sapabot webhooks and agent tools integration', () => {
  it('handles GOWA webhook end-to-end with dedupe and is_from_me auto-pause', async () => {
    const { cookie } = await bootstrapAdmin()
    const secret = 'gowa-test-secret'
    await call('/api/admin/settings/sapabot-channels', {
      method: 'PUT',
      cookie,
      body: { changes: { 'sapabot.gowaWebhookSecret': secret, 'sapabot.gowaBaseUrl': 'https://gowa.example.com' } },
    })

    const bodyStr = JSON.stringify({
      event: 'message',
      payload: { chat_id: '628555666777@s.whatsapp.net', is_from_me: true, body: 'Saya balas langsung' },
    })
    const ts = Math.floor(Date.now() / 1000)
    const sig = `sha256=${await hmacSha256Hex(secret, `${ts}.${bodyStr}`)}`
    const headers = {
      'x-webhook-timestamp': String(ts),
      'x-webhook-signature-256': sig,
      'x-webhook-request-id': 'req-uuid-1',
    }

    // First delivery succeeds and pauses the conversation
    const r1 = await call('/api/webhooks/gowa', { method: 'POST', headers, body: JSON.parse(bodyStr) })
    expect(r1.status).toBe(200)
    const conv = await database(env).sapabotGetOrCreateConv('gowa', '628555666777@s.whatsapp.net')
    expect(await database(env).sapabotIsConvPaused(conv.id)).toBe(true)

    // Retry with same X-Webhook-Request-Id is deduplicated
    const r2 = await call('/api/webhooks/gowa', { method: 'POST', headers, body: JSON.parse(bodyStr) })
    expect(r2.status).toBe(200)
    const j2 = (await r2.json()) as { duplicate?: boolean }
    expect(j2.duplicate).toBe(true)
  })

  it('executes agent tools (searchKb, catalogQuery, captureLead, handoffHuman, pauseBot)', async () => {
    const db = database(env)
    await db.sapabotSaveKbDoc({ title: 'Garansi', content: 'Garansi resmi 30 hari tukar baru.' })
    await db.sapabotSaveCatalogItem({ name: 'Matcha Ceremonial', sku: 'MTC-1', price: 120000, description: 'Uji Kyoto' })
    const conv = await db.sapabotGetOrCreateConv('telegram', '12345', 'Rina')
    const chCfg = await db.sapabotChannelConfig()

    const kbRes = await executeTool('searchKb', JSON.stringify({ query: 'garansi' }), {
      env,
      conversationId: conv.id,
      channelUserId: '12345',
      channelCfg: chCfg,
    })
    expect((kbRes.output as { hits: unknown[] }).hits).toHaveLength(1)

    const catRes = await executeTool('catalogQuery', JSON.stringify({ query: 'matcha' }), {
      env,
      conversationId: conv.id,
      channelUserId: '12345',
      channelCfg: chCfg,
    })
    expect((catRes.output as { matches: unknown[] }).matches).toHaveLength(1)

    const leadRes = await executeTool('captureLead', JSON.stringify({ name: 'Rina', intent: 'Beli Matcha' }), {
      env,
      conversationId: conv.id,
      channelUserId: '12345',
      channelCfg: chCfg,
    })
    expect((leadRes.output as { saved: boolean }).saved).toBe(true)

    const handoffRes = await executeTool(
      'handoffHuman',
      JSON.stringify({ reason: 'Refund', summary: 'Minta pengembalian dana', category: 'billing' }),
      { env, conversationId: conv.id, channelUserId: '12345', channelCfg: chCfg },
    )
    expect((handoffRes.output as { escalated: boolean }).escalated).toBe(true)

    await executeTool('pauseBot', JSON.stringify({ minutes: 30 }), {
      env,
      conversationId: conv.id,
      channelUserId: '12345',
      channelCfg: chCfg,
    })
    expect(await db.sapabotIsConvPaused(conv.id)).toBe(true)
  })
})
