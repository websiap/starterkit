// Connecting the Telegram bot: the app registers its own webhook with a secret, and takes in nothing without one.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { exports } from 'cloudflare:workers'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { TelegramStatus } from './contract'
import { inDatabase, saveTelegram, TELEGRAM_SECRET } from './testing'

const TOKEN = `123456789:${'A'.repeat(35)}`
const OTHER = `987654321:${'B'.repeat(35)}`
const HOST = 'toko.example.com'
const HOOK = `https://${HOST}/api/webhooks/telegram`

/** What the fake Telegram knows of each bot. */
let bots: Map<string, { username: string; url: string; secret?: string; allowed?: string[]; pending?: number; error?: string }>
let calls: string[]
/** Answers a method in place of the fake. */
let answers: Record<string, () => Response>
let logged: string[]
let cookie: string

beforeEach(async () => {
  bots = new Map([[TOKEN, { username: 'toko_bot', url: '' }], [OTHER, { username: 'lain_bot', url: '' }]])
  calls = []
  answers = {}
  logged = []
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => { logged.push(args.map(a => (a instanceof Error ? `${a.message}\n${a.stack}` : String(a))).join(' ')) })
  }
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const [, token, method] = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url)!
    const body = JSON.parse(String(init?.body)) as { url: string; secret_token: string; allowed_updates: string[] }
    calls.push(method!)
    if (answers[method!]) return answers[method!]!()
    const bot = bots.get(token!)
    if (!bot) return Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }, { status: 401 })
    if (method === 'setWebhook') Object.assign(bot, { url: body.url, secret: body.secret_token, allowed: body.allowed_updates })
    if (method === 'deleteWebhook') Object.assign(bot, { url: '', secret: undefined })
    return Response.json({
      ok: true,
      result: method === 'getMe' ? { is_bot: true, first_name: 'Toko Kopi', username: bot.username }
        : method === 'getWebhookInfo' ? { url: bot.url, allowed_updates: bot.allowed, pending_update_count: bot.pending ?? 0, last_error_message: bot.error }
        : true,
    })
  })
  cookie = (await bootstrapAdmin()).cookie
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

/** A request as the browser sends it from this address. */
const from = (origin: string, method: string, body?: unknown, session = cookie) =>
  exports.default.fetch(new Request(`${origin}/api/admin/sapabot/channels/telegram`, {
    method, headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: session }, body: body === undefined ? undefined : JSON.stringify(body),
  }))
const connect = (token?: string, origin = `https://${HOST}`) => from(origin, 'POST', { token })
const status = async () => (await from(`https://${HOST}`, 'GET')).json<TelegramStatus>()
let updateId = 1
/** What Telegram, or anyone else, sends to the webhook. */
const deliver = (secret?: string, url = HOOK) => exports.default.fetch(new Request(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(secret !== undefined && { 'x-telegram-bot-api-secret-token': secret }) },
  body: JSON.stringify({ update_id: updateId++, message: { chat: { id: 77, type: 'private' }, from: { first_name: 'Rani' }, text: 'Halo' } }),
}))
const conversations = () => inDatabase(({ sql }) => sql.exec('SELECT count(*) AS n FROM sb_conversations').one().n)
const saved = () => database(env).sapabotChannelConfig()

describe('connecting', () => {
  it('checks the token, registers this address with a secret, and takes in only what carries it', async () => {
    expect((await status()).state).toBe('none')
    const response = await connect(` ${TOKEN}\n`)
    const text = await response.text()
    expect([response.status, JSON.parse(text)]).toEqual([200, { bot: { name: 'Toko Kopi', username: 'toko_bot' } }])
    expect(calls).toEqual(['getMe', 'setWebhook'])
    const bot = bots.get(TOKEN)!
    expect(bot).toMatchObject({ url: HOOK, allowed: ['message', 'callback_query'], secret: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect(await saved()).toMatchObject({ telegramBotToken: TOKEN, telegramWebhookSecret: bot.secret })

    const now = await (await from(`https://${HOST}`, 'GET')).text()
    expect(JSON.parse(now)).toEqual({ state: 'connected', bot: { name: 'Toko Kopi', username: 'toko_bot' }, host: HOST, problem: null, missesPresses: false })
    for (const seen of [text, now, ...logged]) for (const secret of [TOKEN, bot.secret!]) expect(seen).not.toContain(secret)

    expect((await Promise.all([undefined, '', 'x', `${bot.secret}x`, bot.secret!.slice(1)].map(s => deliver(s)))).map(r => r.status)).toEqual([401, 401, 401, 401, 401])
    expect(await conversations()).toBe(0)
    expect((await deliver(bot.secret)).status).toBe(200)
    expect(await conversations()).toBe(1)
  })

  it('finds the token in the whole message of BotFather', async () => {
    expect((await connect(`Done! Use this token to access the HTTP API:\n${TOKEN}\nKeep your token secure`)).status).toBe(200)
  })

  it.each([
    ['a text without a token', 'halo', {}, 400, 'bukan token bot'],
    ['no token at all', undefined, {}, 400, 'Tempel dulu'],
    ['an unknown token', `111111111:${'C'.repeat(35)}`, {}, 400, 'tidak mengenal token'],
    ['no network', TOKEN, { getMe: () => { throw new Error(`connect failed: https://api.telegram.org/bot${TOKEN}/getMe`) } }, 502, 'tidak bisa dihubungi'],
    ['a webhook that Telegram refuses', TOKEN, { setWebhook: () => Response.json({ description: 'bad webhook: Failed to resolve host' }, { status: 400 }) }, 502, 'menolak alamat aplikasi ini (toko.example.com)'],
    ['Telegram in trouble', TOKEN, { setWebhook: () => new Response('', { status: 502 }) }, 502, 'Tunggu beberapa menit'],
    ['too many tries', TOKEN, { getMe: () => new Response('', { status: 429 }) }, 503, 'satu menit'],
  ])('says what to do for %s, and saves nothing', async (_, token, over, code, message) => {
    answers = over
    const response = await connect(token)
    const { error } = await response.json<{ error: string }>()
    expect([response.status, error]).toEqual([code, expect.stringContaining(message)])
    expect([error, ...logged].join()).not.toContain(TOKEN)
    expect(await saved()).toMatchObject({ telegramBotToken: '', telegramWebhookSecret: '' })
  })

  it('refuses an address that Telegram cannot use, before asking Telegram anything', async () => {
    for (const origin of ['http://toko.example.com', 'http://localhost:5173', 'https://127.0.0.1', 'https://toko.example.com:9000']) {
      const response = await connect(TOKEN, origin)
      expect([response.status, (await response.json<{ error: string }>()).error]).toEqual([400, expect.stringContaining('alamat https')])
    }
    expect(calls).toEqual([])
  })

  it('keeps the secret of the same bot, so a lost answer of Telegram breaks nothing', async () => {
    await connect(TOKEN)
    const { secret } = bots.get(TOKEN)!
    answers.setWebhook = () => { throw new DOMException('timed out', 'TimeoutError') }
    expect((await connect()).status).toBe(502)
    delete answers.setWebhook
    expect((await connect()).status).toBe(200)
    expect(bots.get(TOKEN)!.secret).toBe(secret)
    expect((await deliver(secret)).status).toBe(200)
  })

  it('takes the webhook from the bot that another one replaces', async () => {
    await connect(TOKEN)
    await connect(OTHER)
    expect([bots.get(TOKEN)!.url, bots.get(OTHER)!.url]).toEqual(['', HOOK])
    expect(await saved()).toMatchObject({ telegramBotToken: OTHER, telegramWebhookSecret: bots.get(OTHER)!.secret })
  })

  it('is for admins, and the settings page cannot save half a connection', async () => {
    const member = await accountSession(cookie, 'staf-cs')
    for (const method of ['GET', 'POST', 'DELETE']) expect((await from(`https://${HOST}`, method, method === 'GET' ? undefined : {}, member)).status).toBe(403)
    const response = await call('/api/admin/settings/sapabot-channels', { method: 'PUT', cookie, body: { changes: { 'sapabot.telegramBotToken': TOKEN } } })
    expect(response.status).toBe(422)
  })
})

describe('disconnecting', () => {
  it('removes the webhook, the token, and the secret', async () => {
    await connect(TOKEN)
    const { secret } = bots.get(TOKEN)!
    expect((await from(`https://${HOST}`, 'DELETE', {})).status).toBe(200)
    expect(bots.get(TOKEN)!.url).toBe('')
    expect(await saved()).toMatchObject({ telegramBotToken: '', telegramWebhookSecret: '' })
    expect((await deliver(secret)).status).toBe(401)
    expect((await status()).state).toBe('none')
  })

  it('stays connected when Telegram cannot be reached, and lets go of a token that was revoked', async () => {
    await connect(TOKEN)
    answers.deleteWebhook = () => { throw new Error('down') }
    const response = await from(`https://${HOST}`, 'DELETE', {})
    expect([response.status, (await response.json<{ error: string }>()).error]).toEqual([502, expect.stringContaining('belum diputus')])
    expect((await saved()).telegramBotToken).toBe(TOKEN)
    bots.delete(TOKEN)
    expect((await status()).state).toBe('refused')
    expect((await from(`https://${HOST}`, 'DELETE', {})).status).toBe(200)
    expect((await saved()).telegramBotToken).toBe('')
  })

  it('leaves the webhook of another installation alone', async () => {
    await saveTelegram(TOKEN)
    bots.get(TOKEN)!.url = 'https://lain.example.com/api/webhooks/telegram'
    expect(await status()).toMatchObject({ state: 'elsewhere', host: 'lain.example.com' })
    await from(`https://${HOST}`, 'DELETE', {})
    expect(bots.get(TOKEN)!.url).toBe('https://lain.example.com/api/webhooks/telegram')
  })
})

describe('the state of the connection', () => {
  it('says "connected" only when Telegram does', async () => {
    await saveTelegram(TOKEN)
    expect((await status()).state).toBe('unregistered')
    bots.get(TOKEN)!.url = HOOK
    expect((await status()).state).toBe('connected')
    bots.get(TOKEN)!.allowed = ['message']
    expect(await status()).toMatchObject({ state: 'connected', missesPresses: true })
    answers.getWebhookInfo = () => { throw new Error('down') }
    expect((await status()).state).toBe('unreachable')
  })

  it('tells why messages wait, in plain words, and nothing about an error that is over', async () => {
    await saveTelegram(TOKEN)
    const bot = Object.assign(bots.get(TOKEN)!, { url: HOOK, error: 'Wrong response from the webhook: 401 Unauthorized' })
    expect((await status()).problem).toBeNull()
    bot.pending = 3
    expect((await status()).problem).toBe('3 pesan masih tertahan di Telegram: kunci sambungannya tidak cocok. Tekan "Hubungkan ulang".')
    bot.error = 'Connection timed out'
    expect((await status()).problem).toContain('tidak menjawab')
  })
})

describe('an installation that was registered by hand without a secret (up to v0.1.2)', () => {
  beforeEach(async () => {
    await saveTelegram(TOKEN, null)
    Object.assign(bots.get(TOKEN)!, { url: HOOK, allowed: ['message'] })
  })

  it('gets a secret with the first message, which Telegram then delivers again', async () => {
    expect(await (await call('/api/sapabot/status', { cookie })).json()).toMatchObject({ telegramSilent: true, connectedChannels: 0 })
    expect((await status()).state).toBe('unsecured')
    // Refused, although it comes from Telegram: nothing proves that. Telegram keeps it, and tries again.
    expect((await deliver()).status).toBe(503)
    expect(await conversations()).toBe(0)
    const bot = bots.get(TOKEN)!
    expect(bot).toMatchObject({ url: HOOK, secret: expect.stringMatching(/^[0-9a-f]{64}$/), allowed: ['message', 'callback_query'] })
    expect((await deliver(bot.secret)).status).toBe(200)
    expect(await conversations()).toBe(1)
    expect((await deliver()).status).toBe(401)
    expect(await (await call('/api/sapabot/status', { cookie })).json()).toMatchObject({ telegramSilent: false, connectedChannels: 1 })
  })

  it('makes one secret when several messages come at once', async () => {
    const answered = await Promise.all([deliver(), deliver(), deliver()])
    expect(answered.map(r => r.status)).toEqual([503, 503, 503])
    expect(calls.filter(method => method === 'setWebhook')).toHaveLength(1)
    expect((await saved()).telegramWebhookSecret).toBe(bots.get(TOKEN)!.secret)
  })

  it('is never taken over by a copy of the database, or by a call to another address', async () => {
    expect((await deliver(undefined, 'https://salinan.example.com/api/webhooks/telegram')).status).toBe(401)
    expect(bots.get(TOKEN)!.secret).toBeUndefined()
    // A stranger who keeps calling makes the app ask Telegram once a minute, not each time.
    for (let i = 0; i < 3; i++) expect((await deliver()).status).toBe(401)
    expect(calls).toEqual(['getWebhookInfo'])
  })

  it('takes nothing in when Telegram cannot be reached, and logs no token', async () => {
    answers.setWebhook = () => { throw new Error(`failed: https://api.telegram.org/bot${TOKEN}/setWebhook`) }
    expect((await deliver()).status).toBe(401)
    expect((await saved()).telegramWebhookSecret).toBe('')
    expect(logged.join('\n')).toContain('no secret')
    expect(logged.join('\n')).not.toContain(TOKEN)
  })
})

it('takes in nothing on any channel that is not set up', async () => {
  const body = { event: 'message', payload: { chat_id: '1', body: 'Halo' }, entry: [], update_id: 1, message: { chat: { id: 1 }, text: 'Halo' } }
  for (const [channel, code] of [['telegram', 401], ['whatsapp', 403], ['gowa', 403]] as const) {
    for (const headers of [undefined, { 'x-telegram-bot-api-secret-token': '', 'x-hub-signature-256': 'sha256=', 'x-webhook-signature-256': '' }]) {
      expect((await call(`/api/webhooks/${channel}`, { method: 'POST', body, headers })).status).toBe(code)
    }
  }
  expect((await call('/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=&hub.challenge=1')).status).toBe(403)
  expect(await conversations()).toBe(0)
  expect(calls).toEqual([])
})

it('keeps the token out of every log line and stored error of a send that fails', async () => {
  await saveTelegram(TOKEN, TELEGRAM_SECRET)
  await call('/api/admin/settings/sapabot-channels', { method: 'PUT', cookie, body: { changes: { 'sapabot.ownerTelegramChatId': '9' } } })
  answers.sendMessage = () => { throw new Error(`failed: https://api.telegram.org/bot${TOKEN}/sendMessage`) }
  const response = await call('/api/admin/sapabot/channels/test-telegram', { method: 'POST', cookie, body: {} })
  expect(await response.text()).not.toContain(TOKEN)
  await call('/api/sapabot/auto-replies', { method: 'POST', cookie, body: { kind: 'reply', name: 'Halo', body: 'Hai', keywords: ['halo'] } })
  expect((await deliver(TELEGRAM_SECRET)).status).toBe(200)
  const errors = await inDatabase(({ sql }) => JSON.stringify(sql.exec('SELECT send_error FROM sb_messages').toArray()))
  expect(errors).toContain('failed')
  expect(errors + logged.join('\n')).not.toContain(TOKEN)
})
