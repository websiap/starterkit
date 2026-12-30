import { env, exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { database } from '@/server/db'
import { bootstrapAdmin, ORIGIN } from '../../../tests/helpers'
import { parseRssFeed } from './apps/data-ai'

afterEach(() => {
  vi.restoreAllMocks()
})

function hookRequest(path: string, init: RequestInit = {}) {
  return exports.default.fetch(new Request(`${ORIGIN}${path}`, init))
}

async function generateTestServiceAccountJson() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  let bin = ''
  for (const b of pkcs8) bin += String.fromCharCode(b)
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(bin)}\n-----END PRIVATE KEY-----`
  return JSON.stringify({
    type: 'service_account',
    client_email: 'flowkit-test@example.iam.gserviceaccount.com',
    private_key: pem,
  })
}

describe('Phase 3: Telegram webhook trigger & sendMessage', () => {
  it('verifies X-Telegram-Bot-Api-Secret-Token, parses update, and replies via Bot API', async () => {
    const { user } = await bootstrapAdmin('owner')
    const db = database(env)

    const conn = await db.flowkitCreateConnection(user.id, {
      app_key: 'telegram',
      name: 'Bot Utama',
      credentials: { botToken: '123:TEST_TOKEN' },
    })

    const created = await db.flowkitCreateFlow(user.id, {
      name: 'Telegram Auto Reply',
      hook_secret: 'tg_secret_99',
    })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'telegram',
      action_key: 'newMessage',
      parameters: { workSynchronously: true },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'telegram',
      action_key: 'sendMessage',
      connection_id: conn.id,
      parameters: {
        chatId: '{{trigger.chatId}}',
        text: 'Halo {{trigger.fromName}}, pesanmu: {{trigger.text}}',
      },
    })
    await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })

    const sent: { url: string; body: Record<string, unknown> }[] = []
    const realFetch = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === 'https://api.telegram.org/bot123:TEST_TOKEN/sendMessage') {
        sent.push({ url, body: JSON.parse(String(init?.body ?? '{}')) })
        return Promise.resolve(Response.json({ ok: true, result: { message_id: 77, date: 1700000000 } }))
      }
      return realFetch(input, init)
    })

    const update = {
      update_id: 1,
      message: {
        message_id: 10,
        chat: { id: 555111, type: 'private' },
        from: { id: 555111, first_name: 'Rina', username: 'rina' },
        text: 'cek status',
      },
    }

    // Wrong Telegram secret rejected
    const bad = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-telegram-bot-api-secret-token': 'wrong' },
      body: JSON.stringify(update),
    })
    expect(bad.status).toBe(401)

    // Valid secret triggers reply
    const ok = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-telegram-bot-api-secret-token': 'tg_secret_99' },
      body: JSON.stringify(update),
    })
    expect(ok.status).toBe(200)
    expect(sent).toEqual([
      {
        url: 'https://api.telegram.org/bot123:TEST_TOKEN/sendMessage',
        body: { chat_id: '555111', text: 'Halo Rina, pesanmu: cek status', disable_notification: false },
      },
    ])
  })
})

describe('Phase 3: WhatsApp (GOWA) trigger + AI structuredExtract + GOWA reply', () => {
  it('ignores is_from_me messages, extracts JSON via AI, and replies via GOWA', async () => {
    const { user } = await bootstrapAdmin('owner')
    const db = database(env)

    const aiConn = await db.flowkitCreateConnection(user.id, {
      app_key: 'ai',
      name: 'OpenAI Key',
      credentials: { provider: 'openai', apiKey: 'sk-test-ai' },
    })
    const waConn = await db.flowkitCreateConnection(user.id, {
      app_key: 'whatsapp',
      name: 'GOWA Toko',
      credentials: { provider: 'gowa', gowaUrl: 'https://gowa.example.com', gowaUsername: 'admin', gowaPassword: 'pw' },
    })

    const created = await db.flowkitCreateFlow(user.id, { name: 'WA AI Helper' })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'whatsapp',
      action_key: 'incomingMessage',
      parameters: { workSynchronously: true },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'ai',
      action_key: 'structuredExtract',
      connection_id: aiConn.id,
      parameters: {
        schemaHint: '{"intent": string}',
        prompt: '{{trigger.text}}',
      },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'whatsapp',
      action_key: 'sendMessage',
      connection_id: waConn.id,
      parameters: {
        to: '{{trigger.from}}',
        text: 'Intent terdeteksi: {{step1.data.intent}}',
      },
    })
    await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })

    const gowaSent: Record<string, unknown>[] = []
    const realFetch = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === 'https://api.openai.com/v1/chat/completions') {
        return Promise.resolve(Response.json({
          choices: [{ message: { content: '{"intent":"order_status"}' } }],
          usage: { total_tokens: 42 },
        }))
      }
      if (url === 'https://gowa.example.com/send/message') {
        gowaSent.push(JSON.parse(String(init?.body ?? '{}')))
        return Promise.resolve(Response.json({ code: 'SUCCESS' }))
      }
      return realFetch(input, init)
    })

    // is_from_me is filtered out cleanly (422 in sync mode, no outbound GOWA call)
    const ignored = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'message', payload: { id: 'm1', from: '628111@s.whatsapp.net', is_from_me: true, body: 'halo' } }),
    })
    expect(ignored.status).toBe(422)
    expect(gowaSent).toHaveLength(0)

    // Customer message runs AI extraction and replies via GOWA
    const ok = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'message', payload: { id: 'm2', from: '628999@s.whatsapp.net', from_name: 'Adi', is_from_me: false, body: 'pesanan saya sudah dikirim?' } }),
    })
    expect(ok.status).toBe(200)
    expect(gowaSent).toEqual([{ phone: '628999@s.whatsapp.net', message: 'Intent terdeteksi: order_status' }])
  })
})

describe('Phase 3: WhatsApp (Meta Cloud API) sendMessage', () => {
  it('calls Meta Graph API v26.0 with bearer auth, JSON headers, and text body', async () => {
    const { user } = await bootstrapAdmin('owner')
    const db = database(env)

    const waConn = await db.flowkitCreateConnection(user.id, {
      app_key: 'whatsapp',
      name: 'WA Cloud',
      credentials: { provider: 'cloud', accessToken: 'meta_tok_123', phoneNumberId: '100200300' },
    })

    const created = await db.flowkitCreateFlow(user.id, { name: 'WA Cloud Notify' })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'webhook',
      action_key: 'catchRawWebhook',
      parameters: { workSynchronously: true },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'whatsapp',
      action_key: 'sendMessage',
      connection_id: waConn.id,
      parameters: {
        to: '+62 812-3456-7890',
        text: 'Halo {{trigger.body.name}}',
      },
    })
    await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })

    const calls: { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> }[] = []
    const realFetch = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url.startsWith('https://graph.facebook.com/')) {
        const headers = Object.fromEntries(new Headers(init?.headers).entries())
        calls.push({
          url,
          method: init?.method ?? 'GET',
          headers,
          body: JSON.parse(String(init?.body ?? '{}')),
        })
        return Promise.resolve(Response.json({ messages: [{ id: 'wamid.test123' }] }))
      }
      return realFetch(input, init)
    })

    const res = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Budi' }),
    })
    expect(res.status).toBe(200)
    expect(calls).toEqual([
      {
        url: 'https://graph.facebook.com/v26.0/100200300/messages',
        method: 'POST',
        headers: {
          authorization: 'Bearer meta_tok_123',
          'content-type': 'application/json',
        },
        body: {
          messaging_product: 'whatsapp',
          to: '6281234567890',
          type: 'text',
          text: { body: 'Halo Budi' },
        },
      },
    ])
    const execs = await db.flowkitListExecutions(user.id, flow.id, 1)
    const detail = await db.flowkitGetExecution(user.id, execs[0]!.id)
    expect(detail?.steps[1]?.output).toEqual({ ok: true, provider: 'cloud', messageId: 'wamid.test123' })
  })
})

describe('Phase 3: Google Sheets Service Account JWT + appendRow & lookupRows', () => {
  it('signs real RS256 JWT with WebCrypto, exchanges token, and appends row', async () => {
    const { user } = await bootstrapAdmin('owner')
    const db = database(env)
    const saJson = await generateTestServiceAccountJson()

    const sheetsConn = await db.flowkitCreateConnection(user.id, {
      app_key: 'sheets',
      name: 'Sheets SA',
      credentials: { serviceAccountJson: saJson },
    })

    const created = await db.flowkitCreateFlow(user.id, { name: 'Log ke Sheets' })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'webhook',
      action_key: 'catchRawWebhook',
      parameters: { workSynchronously: true },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'sheets',
      action_key: 'appendRow',
      connection_id: sheetsConn.id,
      parameters: {
        spreadsheetId: 'https://docs.google.com/spreadsheets/d/SHEET_ABC_123/edit',
        sheetName: 'Orders',
        values: ['{{trigger.body.id}}', '{{trigger.body.total}}'],
      },
    })
    await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })

    const appended: unknown[] = []
    const realFetch = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === 'https://oauth2.googleapis.com/token') {
        const body = String(init?.body ?? '')
        expect(body).toContain('grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer')
        expect(body).toContain('assertion=eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.')
        return Promise.resolve(Response.json({ access_token: 'ya29.fake_token', expires_in: 3600 }))
      }
      if (url.startsWith('https://sheets.googleapis.com/v4/spreadsheets/SHEET_ABC_123/values/Orders:append')) {
        appended.push(JSON.parse(String(init?.body ?? '{}')))
        return Promise.resolve(Response.json({ updates: { updatedRange: 'Orders!A2:B2', updatedRows: 1 } }))
      }
      return realFetch(input, init)
    })

    const res = await hookRequest(`/api/hooks/${flow.hook_token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'ORD-55', total: 95000 }),
    })
    expect(res.status).toBe(200)
    expect(appended).toEqual([{ values: [['ORD-55', '95000']] }])
  })
})

describe('Phase 3: RSS polling trigger dedup + Slack & Discord actions', () => {
  it('parses RSS & Atom XML and triggers Slack + Discord only once per unique item', async () => {
    const sampleXml = `<?xml version="1.0"?>
      <rss version="2.0"><channel><title>Blog</title>
        <item><guid>post-1</guid><title>Rilis Flowkit v1</title><link>https://blog.example.com/1</link><description><![CDATA[Halo &amp; selamat!]]></description></item>
        <item><guid>post-2</guid><title>Tips Cloudflare</title><link>https://blog.example.com/2</link></item>
      </channel></rss>`
    const parsed = parseRssFeed(sampleXml)
    expect(parsed).toHaveLength(2)
    expect(parsed[0]!.summary).toBe('Halo & selamat!')

    const { user } = await bootstrapAdmin('owner')
    const db = database(env)
    const created = await db.flowkitCreateFlow(user.id, { name: 'RSS ke Slack & Discord' })
    if ('error' in created) throw new Error(created.error)
    const flow = created.flow

    await db.flowkitAddStep(user.id, flow.id, {
      type: 'trigger',
      app_key: 'rss',
      action_key: 'newFeedItem',
      parameters: { feedUrl: 'https://blog.example.com/rss.xml', intervalMinutes: 5 },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'slack',
      action_key: 'sendWebhookMessage',
      parameters: { webhookUrl: 'https://hooks.slack.com/services/T0/B0/XX', text: 'Artikel baru: {{trigger.title}}' },
    })
    await db.flowkitAddStep(user.id, flow.id, {
      type: 'action',
      app_key: 'discord',
      action_key: 'sendWebhookMessage',
      parameters: { webhookUrl: 'https://discord.com/api/webhooks/1/tok', content: '{{trigger.link}}' },
    })
    await db.flowkitUpdateFlow(user.id, flow.id, { status: 'active' })

    const slackMsgs: string[] = []
    const discordMsgs: string[] = []
    const realFetch = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (url === 'https://blog.example.com/rss.xml') {
        return Promise.resolve(new Response(sampleXml, { status: 200, headers: { 'Content-Type': 'application/xml' } }))
      }
      if (url === 'https://hooks.slack.com/services/T0/B0/XX') {
        slackMsgs.push((JSON.parse(String(init?.body ?? '{}')) as { text: string }).text)
        return Promise.resolve(new Response('ok', { status: 200 }))
      }
      if (url === 'https://discord.com/api/webhooks/1/tok') {
        discordMsgs.push((JSON.parse(String(init?.body ?? '{}')) as { content: string }).content)
        return Promise.resolve(new Response(null, { status: 204 }))
      }
      return realFetch(input, init)
    })

    // First poll tick triggers both items
    const t1 = Date.now() + 6 * 60_000
    await db.flowkitRunDueJobs(t1)
    expect(slackMsgs).toEqual(['Artikel baru: Rilis Flowkit v1', 'Artikel baru: Tips Cloudflare'])
    expect(discordMsgs).toEqual(['https://blog.example.com/1', 'https://blog.example.com/2'])

    // Second poll tick with identical feed triggers ZERO duplicates thanks to flowkit_poll_seen
    await db.flowkitRunDueJobs(t1 + 6 * 60_000)
    expect(slackMsgs).toHaveLength(2)
    expect(discordMsgs).toHaveLength(2)
  })
})
