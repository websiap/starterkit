// Incoming messages from webhook to answer: nothing lost, nothing stored or answered twice (SPEC 7.3 and 7.7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { applyMigrations, migrations } from '@/server/migrations'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { analyzePendingConversations } from './automation/insights'
import { hmacSha256Hex } from './channels/shared'
import type { ChannelId } from './contract'

type AiRequest = { messages: { role: string; content: string }[] }
type AiReply = string | { tool: string; args: unknown }

/** What the bot sent, per channel in one shape: to whom, and the text. */
let sent: { chat_id: string; text: string }[]
/** The Telegram chat that refuses messages. */
let refusedChat: string | null
let aiRequests: AiRequest[]
/** Answers one AI request. A test replaces it to do something while the AI "works". */
let ai: (request: AiRequest) => AiReply | Promise<AiReply>
let updateId = 1
const SECRET = 'test-secret'
let cookie: string

beforeEach(async () => {
  sent = []
  refusedChat = null
  aiRequests = []
  ai = () => 'Baik, Kak.'
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://api.telegram.org/')) {
      const message = JSON.parse(String(init?.body)) as { chat_id: string; text: string }
      if (message.chat_id === refusedChat) return Response.json({ ok: false, description: 'chat not found' }, { status: 400 })
      sent.push(message)
      return Response.json({ ok: true })
    }
    if (url.startsWith('https://graph.facebook.com/')) {
      const message = JSON.parse(String(init?.body)) as { to: string; text: { body: string } }
      sent.push({ chat_id: message.to, text: message.text.body })
      return Response.json({ messages: [{ id: 'wamid.out' }] })
    }
    if (url.startsWith('https://gowa.example.com/')) {
      const message = JSON.parse(String(init?.body)) as { phone: string; message: string }
      sent.push({ chat_id: message.phone, text: message.message })
      return Response.json({ code: 'SUCCESS' })
    }
    if (url.startsWith('https://api.openai.com/')) {
      const request = JSON.parse(String(init?.body)) as AiRequest
      aiRequests.push(request)
      const reply = await ai(request)
      const message = typeof reply === 'string'
        ? { content: reply }
        : { content: null, tool_calls: [{ id: 't1', type: 'function', function: { name: reply.tool, arguments: JSON.stringify(reply.args) } }] }
      return Response.json({ choices: [{ message }], usage: { prompt_tokens: 100, completion_tokens: 10 } })
    }
    throw new Error(`Unexpected request to ${url}`)
  })
  cookie = (await bootstrapAdmin()).cookie
  await settings('sapabot-ai', { 'sapabot.aiProvider': 'openai', 'sapabot.aiApiKey': 'sk-test' })
  await settings('sapabot-channels', {
    'sapabot.telegramBotToken': '123:ABC',
    'sapabot.waPhoneNumberId': '1', 'sapabot.waAccessToken': 'wa-token', 'sapabot.waAppSecret': SECRET,
    'sapabot.gowaBaseUrl': 'https://gowa.example.com', 'sapabot.gowaWebhookSecret': SECRET,
  })
  await settings('sapabot', { 'sapabot.bufferSeconds': 60 })
})
afterEach(() => vi.unstubAllGlobals())

async function settings(section: string, changes: Record<string, unknown>) {
  const response = await call(`/api/admin/settings/${section}`, { method: 'PUT', cookie, body: { changes } })
  expect(response.status).toBe(200)
}

const agentOf = (user: string, channel = 'telegram') => env.AGENT.get(env.AGENT.idFromName(`${channel}:${user}`))
/** Ends the buffer now: runs the alarm that would answer. False when none is set. */
const answer = (user: string, channel?: string) => runDurableObjectAlarm(agentOf(user, channel))
const conversation = (user: string, channel: ChannelId = 'telegram') => database(env).sapabotGetOrCreateConv(channel, user)
const say = (user: string, text: string, id = updateId++) =>
  call('/api/webhooks/telegram', {
    method: 'POST',
    body: { update_id: id, message: { chat: { id: user, type: 'private' }, from: { first_name: 'Rani' }, text } },
  })
/** A WhatsApp Cloud API delivery. Meta gives times in seconds, as text. */
async function sayWhatsApp(user: string, text: string, id: string, at = Date.now()) {
  const message = { from: user, id, timestamp: String(Math.floor(at / 1000)), type: 'text', text: { body: text } }
  const body = { entry: [{ changes: [{ value: { messages: [message] } }] }] }
  const signature = `sha256=${await hmacSha256Hex(SECRET, JSON.stringify(body))}`
  return call('/api/webhooks/whatsapp', { method: 'POST', body, headers: { 'x-hub-signature-256': signature } })
}
async function gowa(payload: Record<string, unknown>, requestId: string, event = 'message') {
  const body = { event, payload }
  const time = String(Math.floor(Date.now() / 1000))
  const signature = `sha256=${await hmacSha256Hex(SECRET, `${time}.${JSON.stringify(body)}`)}`
  return call('/api/webhooks/gowa', {
    method: 'POST', body,
    headers: { 'x-webhook-timestamp': time, 'x-webhook-signature-256': signature, 'x-webhook-request-id': requestId },
  })
}
async function thread(user: string, channel?: ChannelId) {
  const conv = await conversation(user, channel)
  return (await database(env).sapabotLastMessages(conv.id, 100)).map(m => `${m.role}: ${m.content}`)
}
const customerTexts = (request: AiRequest | undefined) => request?.messages.filter(m => m.role === 'user').map(m => m.content)

describe('messages stored on arrival', () => {
  it('stores and later answers a message that arrives during an AI turn (TC-06)', async () => {
    await say('during', 'Halo')
    ai = async () => {
      if (aiRequests.length === 1) await say('during', 'Ada stok kopi?')
      return `Jawaban ${aiRequests.length}`
    }
    await answer('during')
    expect(await thread('during')).toEqual(['user: Halo', 'user: Ada stok kopi?', 'assistant: Jawaban 1'])

    expect(await answer('during')).toBe(true)
    expect(await thread('during')).toEqual(['user: Halo', 'user: Ada stok kopi?', 'assistant: Jawaban 1', 'assistant: Jawaban 2'])
    // The second question comes last, after the answer to the first, and each text is there once.
    expect(aiRequests[1]!.messages.filter(m => m.role !== 'system').map(m => m.content)).toEqual(['Halo', 'Jawaban 1', 'Ada stok kopi?'])
    expect(sent.map(m => m.text)).toEqual(['Jawaban 1', 'Jawaban 2'])
  })

  it('leaves a message that arrives before the history is read to the next turn', async () => {
    await say('between', 'Halo')
    ai = async () => {
      if (aiRequests.length === 1) {
        await say('between', 'Pertanyaan kedua')
        return { tool: 'searchKb', args: { query: 'kopi' } }
      }
      return 'Selesai'
    }
    await answer('between')
    expect(aiRequests.slice(0, 2).every(request => !JSON.stringify(request).includes('Pertanyaan kedua'))).toBe(true)
    await answer('between')
    expect(customerTexts(aiRequests.at(-1))?.at(-1)).toBe('Pertanyaan kedua')
  })

  it('shows a message in the Inbox before the buffer ends', async () => {
    await say('early', 'Halo')
    const { items } = await (await call('/api/sapabot/inbox', { cookie })).json<{ items: { last_message: string }[] }>()
    expect(items.map(item => item.last_message)).toEqual(['Halo'])
  })

  it('stores each message of a burst, joins them for the AI, and answers once', async () => {
    for (const text of ['Halo', 'mau tanya', 'harga kopi?']) await say('burst', text)
    await answer('burst')
    expect(await thread('burst')).toEqual(['user: Halo', 'user: mau tanya', 'user: harga kopi?', 'assistant: Baik, Kak.'])
    expect(customerTexts(aiRequests[0])).toEqual(['Halo\nmau tanya\nharga kopi?'])
    await say('burst', 'oke')
    await answer('burst')
    expect(customerTexts(aiRequests[1])).toEqual(['Halo\nmau tanya\nharga kopi?', 'oke'])
  })

  it('answers again after a restart that broke a turn off', async () => {
    await say('broken', 'Halo')
    // The database is out of reach when the answer is to be stored, as when the Durable Object restarts.
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => {
      storage.sql.exec("CREATE TRIGGER broken BEFORE INSERT ON sb_messages WHEN NEW.role = 'assistant' BEGIN SELECT RAISE(ABORT, 'down'); END")
    })
    await runInDurableObject(agentOf('broken'), instance => expect(instance.processBuffer()).rejects.toThrow('down'))
    expect(sent).toEqual([])
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => { storage.sql.exec('DROP TRIGGER broken') })
    await answer('broken')
    expect(await thread('broken')).toEqual(['user: Halo', 'assistant: Baik, Kak.'])
    expect(sent).toHaveLength(1)
  })
})

describe('repeated deliveries (TC-17)', () => {
  /** Delivers one message; the same `id` again is the channel's retry. */
  const deliver: Record<ChannelId, (user: string, text: string, id: number) => Promise<Response>> = {
    telegram: say,
    whatsapp: (user, text, id) => sayWhatsApp(user, text, `wamid.${id}`),
    gowa: (user, text, id) => gowa({ chat_id: user, body: text }, `request-${id}`),
  }
  const channels = Object.keys(deliver) as ChannelId[]
  const inDb = (change: (sql: SqlStorage) => void) =>
    runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => change(storage.sql))

  it.each(channels)('stores and answers a %s message once, however often it is delivered', async channel => {
    const user = `twice-${channel}`
    const first = () => deliver[channel](user, 'Halo', 501)
    expect((await Promise.all([first(), first()])).map(response => response.status)).toEqual([200, 200])
    await answer(user, channel)
    // Meta retries for days: also after the answer.
    expect((await first()).status).toBe(200)
    await answer(user, channel)
    expect(await thread(user, channel)).toEqual(['user: Halo', 'assistant: Baik, Kak.'])
    expect(sent.map(m => m.text)).toEqual(['Baik, Kak.'])

    // The same words in a new delivery are a new message.
    await deliver[channel](user, 'Halo', 502)
    await answer(user, channel)
    expect(await thread(user, channel)).toHaveLength(4)
  })

  it.each(channels)('lets the retry of a %s message through when storing it failed', async channel => {
    const user = `unstored-${channel}`
    await inDb(sql => sql.exec("CREATE TRIGGER broken BEFORE INSERT ON sb_messages BEGIN SELECT RAISE(ABORT, 'down'); END"))
    expect((await deliver[channel](user, 'Halo', 511)).status).toBe(500)
    await inDb(sql => sql.exec('DROP TRIGGER broken'))
    expect((await deliver[channel](user, 'Halo', 511)).status).toBe(200)
    await answer(user, channel)
    expect(await thread(user, channel)).toEqual(['user: Halo', 'assistant: Baik, Kak.'])
  })

  it.each(channels)('does not store a %s message again when something failed after storing it', async channel => {
    const user = `stored-${channel}`
    await runInDurableObject(agentOf(user, channel), (_, { storage }) => {
      vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('restarted'))
    })
    expect((await deliver[channel](user, 'Halo', 521)).status).toBe(500)
    expect(await thread(user, channel)).toEqual(['user: Halo'])
    expect((await deliver[channel](user, 'Halo', 521)).status).toBe(200)
    await answer(user, channel)
    expect(await thread(user, channel)).toEqual(['user: Halo', 'assistant: Baik, Kak.'])
    expect(sent).toHaveLength(1)
  })

  it('knows an answered message by its row when the agent no longer remembers the delivery', async () => {
    await say('forgot', 'Halo', 531)
    await answer('forgot')
    await runInDurableObject(agentOf('forgot'), (_, { storage }) => storage.deleteAll())
    await say('forgot', 'Halo', 531)
    await answer('forgot')
    expect(await thread('forgot')).toEqual(['user: Halo', 'assistant: Baik, Kak.'])
  })

  it('pauses once for a message of the owner that is delivered twice', async () => {
    const owner = () => gowa({ chat_id: 'owner-twice', is_from_me: true, body: 'Saya bantu' }, 'request-owner')
    await owner()
    const { id } = await conversation('owner-twice', 'gowa')
    expect(await database(env).sapabotIsConvPaused(id)).toBe(true)
    await database(env).sapabotSetConvPaused(id, null)
    expect(await (await owner()).json()).toEqual({ ok: true, duplicate: true })
    expect(await database(env).sapabotIsConvPaused(id)).toBe(false)
  })
})

describe('channel rules', () => {
  it('does not take the bot\'s own message on GOWA for one of the owner (TC-20)', async () => {
    await gowa({ chat_id: 'own-api', is_from_me: true, source: 'api', body: 'Baik, Kak.' }, 'request-api')
    const { id } = await conversation('own-api', 'gowa')
    expect(await database(env).sapabotIsConvPaused(id)).toBe(false)
    await gowa({ chat_id: 'own-api', is_from_me: true, body: 'Saya bantu ya' }, 'request-phone')
    expect(await database(env).sapabotIsConvPaused(id)).toBe(true)
  })

  it('alerts the owner once about a GOWA device event that is delivered twice', async () => {
    await settings('sapabot-channels', { 'sapabot.ownerTelegramChatId': '999' })
    for (const _ of [1, 2]) await gowa({ reason: 'logged_out' }, 'request-device', 'device.disconnected')
    expect(sent.map(m => m.chat_id)).toEqual(['999'])
  })

  it('stores a WhatsApp message that arrives 23 hours late, and does not answer it (TC-25)', async () => {
    const sentAt = (Math.floor(Date.now() / 1000) - 23 * 60 * 60) * 1000
    await sayWhatsApp('late-wa', 'Masih buka?', 'wamid.late', sentAt)
    expect(await answer('late-wa', 'whatsapp')).toBe(false)
    expect(aiRequests).toEqual([])
    const { id, last_message_at } = await conversation('late-wa', 'whatsapp')
    expect((await database(env).sapabotLastMessages(id)).map(m => [m.content, m.created_at])).toEqual([['Masih buka?', sentAt]])
    // The conversation is at the top of the Inbox all the same.
    expect(last_message_at).toBeGreaterThan(Date.now() - 60_000)

    await sayWhatsApp('late-wa', 'Halo?', 'wamid.hour', Date.now() - 22 * 60 * 60 * 1000)
    await answer('late-wa', 'whatsapp')
    expect(sent.map(m => m.text)).toEqual(['Baik, Kak.'])
  })
})

describe('owner alerts (TC-15)', () => {
  const OWNER = 'pemilik@contoh.id'
  const mail = { 'mail.enabled': true, 'mail.host': '127.0.0.1', 'mail.port': 1, 'mail.fromAddress': 'bot@contoh.id', 'mail.password': 'test' }
  const query = <T extends Record<string, SqlStorageValue>>(statement: string) =>
    runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => storage.sql.exec<T>(statement).toArray())
  const outbox = () => query<{ to_address: string; subject: string; text_body: string }>('SELECT to_address, subject, text_body FROM mail_outbox')

  /** The customer asks for a person, and the AI calls the team. */
  async function handoff(user: string) {
    await say(user, 'Mau bicara dengan orang')
    const before = aiRequests.length
    ai = () => aiRequests.length === before + 1
      ? { tool: 'handoffHuman', args: { reason: 'Minta\norang', summary: 'Pelanggan minta bantuan', category: 'other' } }
      : 'Baik, tim kami akan membalas.'
    await answer(user)
    const { id } = await conversation(user)
    return (await database(env).sapabotListTickets('open')).filter(ticket => ticket.conversation_id === id)
  }

  it('puts an email in the outbox for a ticket, and delivers it from the alarm', async () => {
    await settings('mail', mail)
    await settings('sapabot-channels', { 'sapabot.ownerEmail': OWNER })
    const [ticket] = await handoff('mail-on')
    expect(ticket).toBeDefined()
    const mails = await outbox()
    expect(mails).toEqual([{
      to_address: OWNER,
      subject: '[SapaBot] Tiket Eskalasi (other): Minta orang',
      text_body: expect.stringContaining(ticket!.id),
    }])
    expect(sent.map(m => m.text)).toEqual(['Baik, tim kami akan membalas.'])

    // Nothing listens on that port: the first try fails, and the next one is planned.
    await vi.waitFor(async () => {
      await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
      expect(await query('SELECT attempts, status FROM mail_outbox')).toEqual([{ attempts: 1, status: 'pending' }])
      const [mailRow] = await query<{ due: number }>('SELECT next_attempt_at AS due FROM mail_outbox')
      expect(await query("SELECT run_at FROM sb_jobs WHERE kind = 'mail_delivery' AND state = 'pending'")).toEqual([{ run_at: mailRow!.due }])
    }, { timeout: 5_000 })
  })

  it('leaves no mail behind without a mail server, and the ticket and the reply still work', async () => {
    await settings('sapabot-channels', { 'sapabot.ownerEmail': OWNER })
    expect(await handoff('mail-off')).toHaveLength(1)
    expect(await outbox()).toEqual([])
    expect(sent.map(m => m.text)).toEqual(['Baik, tim kami akan membalas.'])
    const summary = () => database(env).sapabotChannelsSummary()
    expect((await summary()).ownerAlertChannels).toEqual([])
    await settings('mail', mail)
    expect((await summary()).ownerAlertChannels).toEqual(['Email'])
  })

  it('keeps the ticket, the reply, and the email when the Telegram alert is refused', async () => {
    await settings('mail', mail)
    await settings('sapabot-channels', { 'sapabot.ownerEmail': OWNER, 'sapabot.ownerTelegramChatId': '999' })
    refusedChat = '999'
    expect(await handoff('alert-refused')).toHaveLength(1)
    expect(await outbox()).toHaveLength(1)
    expect(sent.map(m => m.text)).toEqual(['Baik, tim kami akan membalas.'])
  })

  it('keeps the ticket and the reply when the email address is not one', async () => {
    await settings('mail', mail)
    await settings('sapabot-channels', { 'sapabot.ownerEmail': 'bukan alamat' })
    expect(await handoff('bad-address')).toHaveLength(1)
    expect(await outbox()).toEqual([])
    expect(sent.map(m => m.text)).toEqual(['Baik, tim kami akan membalas.'])
  })
})

describe('pauses', () => {
  it('stores messages in a paused conversation and sends nothing (TC-07)', async () => {
    const conv = await conversation('paused')
    await call(`/api/sapabot/inbox/${conv.id}/pause`, { method: 'POST', cookie, body: {} })
    await say('paused', 'Pak, barangnya belum sampai')
    await answer('paused')
    expect(await thread('paused')).toEqual(['user: Pak, barangnya belum sampai'])
    expect(aiRequests).toEqual([])
    expect(sent).toEqual([])

    // Back with the bot: the next message is answered, and the AI knows what was written meanwhile.
    await call(`/api/sapabot/inbox/${conv.id}/resume`, { method: 'POST', cookie, body: {} })
    await say('paused', 'Halo?')
    await answer('paused')
    expect(customerTexts(aiRequests[0])?.join('\n')).toBe('Pak, barangnya belum sampai\nHalo?')
    expect(sent).toHaveLength(1)
  })

  it('stores messages under the global pause and sends nothing (TC-07)', async () => {
    await settings('sapabot', { 'sapabot.botPaused': true })
    await say('global', 'Halo')
    await answer('global')
    expect(await thread('global')).toEqual(['user: Halo'])
    expect(aiRequests).toEqual([])
    expect(sent).toEqual([])
  })

  it('does not answer a text that was waiting when the pause began', async () => {
    await say('waiting', 'Halo')
    const conv = await conversation('waiting')
    await database(env).sapabotSetConvPaused(conv.id, Date.now() + 60_000)
    await answer('waiting')
    expect(aiRequests).toEqual([])
    expect(await thread('waiting')).toEqual(['user: Halo'])
  })

  it.each(['conversation', 'global'])('neither sends nor stores an answer when a %s pause begins while the AI works (TC-08)', async kind => {
    const user = `late-${kind}`
    await say(user, 'Halo')
    ai = async () => {
      if (kind === 'global') await database(env).sapabotSetGlobalPause(true)
      else await database(env).sapabotSetConvPaused((await conversation(user)).id, Date.now() + 60_000)
      return 'Terlambat'
    }
    await answer(user)
    expect(aiRequests).toHaveLength(1)
    expect(sent).toEqual([])
    expect(await thread(user)).toEqual(['user: Halo'])
  })

  it('still sends the answer of a turn in which the AI itself paused the conversation', async () => {
    await say('self', 'Saya mau bicara dengan orang')
    ai = () => (aiRequests.length === 1 ? { tool: 'pauseBot', args: { minutes: 30 } } : 'Baik, tim kami akan membalas.')
    await answer('self')
    expect(sent.map(m => m.text)).toEqual(['Baik, tim kami akan membalas.'])
    expect(await database(env).sapabotIsConvPaused((await conversation('self')).id)).toBe(true)
  })
})

describe('who counts messages', () => {
  it('pauses on the third identical message that was answered before, not on one quick burst', async () => {
    for (const _ of [1, 2, 3, 4]) await say('repeat', 'halo')
    await answer('repeat')
    expect(sent).toHaveLength(1)

    for (const _ of [1, 2]) { await say('repeat', 'Beli'); await answer('repeat') }
    expect(sent).toHaveLength(3)
    await say('repeat', 'beli ')
    await answer('repeat')
    expect(sent).toHaveLength(3)
    expect(await database(env).sapabotIsConvPaused((await conversation('repeat')).id)).toBe(true)
    expect((await thread('repeat')).at(-1)).toBe('user: beli')
  })

  it('counts AI answers for the daily limit, not customer messages', async () => {
    const conv = await conversation('cap')
    const db = database(env)
    for (let i = 0; i < 70; i++) await db.sapabotAppendMessage({ conversationId: conv.id, role: 'user', content: `pesan ${i}` })
    await say('cap', 'masih dijawab?')
    await answer('cap')
    expect(sent.map(m => m.text)).toEqual(['Baik, Kak.'])

    for (let i = 0; i < 59; i++) await db.sapabotAppendMessage({ conversationId: conv.id, role: 'assistant', content: `jawaban ${i}`, modelUsed: 'gpt-4o-mini' })
    await say('cap', 'dan sekarang?')
    await answer('cap')
    expect(aiRequests).toHaveLength(1)
    expect(sent.at(-1)?.text).toContain('Batas percakapan harian sudah tercapai')
    expect(await db.sapabotIsConvPaused(conv.id)).toBe(true)
    expect((await thread('cap')).slice(-2)[0]).toBe('user: dan sekarang?')
  })

  it('counts exchanges for the follow-up, not the messages of one burst', async () => {
    for (const text of ['Halo', 'mau tanya', 'harga', 'kopi']) await say('follow', text)
    await answer('follow')
    const later = Date.now() + 4 * 60 * 60 * 1000
    expect(await database(env).sapabotPickFollowups(later)).toEqual([])
    for (const text of ['Yang susu?', 'Yang hitam?', 'Bisa antar?']) { await say('follow', text); await answer('follow') }
    expect((await database(env).sapabotPickFollowups(later)).map(c => c.reason)).toEqual(['active'])
  })

  it('analyzes a conversation again only after a new answer', async () => {
    const conv = await conversation('insight')
    const db = database(env)
    const inHours = (hours: number) => Date.now() + hours * 60 * 60 * 1000
    await say('insight', 'Halo')
    await say('insight', 'Ada orang?')
    expect(await db.sapabotCountPendingInsights(inHours(4))).toBe(0)
    await answer('insight')
    ai = () => JSON.stringify({ summary: 'Salam.', bot_score: 4 })
    expect((await analyzePendingConversations(env, { now: Date.now() + 3 * 60 * 60 * 1000 + 60_000 })).analyzed).toBe(1)

    await db.sapabotUpsertInsight({ conversationId: conv.id, analyzedAt: Date.now(), sentiment: 'neutral', resolution: 'resolved', botScore: 4, topics: [], summary: 'Salam.', missedKb: null, saleOpportunity: false, customerFacts: [] })
    await db.sapabotSetConvPaused(conv.id, Date.now() + 60_000)
    await say('insight', 'Pesan untuk tim')
    expect(await db.sapabotPickPendingInsights(inHours(4))).toEqual([])
  })
})

describe('update of a v0.1.0 install', () => {
  const oldState = (conversationId: string, user: string, texts: string[]) => ({
    conversationId, channel: 'telegram', channelUserId: user,
    pendingMessages: texts.map((text, i) => ({ text, receivedAt: Date.now() - 5_000 + i })),
    toolCallsInLast2Turns: 0, lastSearchKbScore: 1, imageRetryCount: 0,
  })

  it('stores and answers once what waited in the buffer', async () => {
    const conv = await conversation('old-1')
    await runInDurableObject(agentOf('old-1'), async (_, state) => {
      await state.storage.put('agent_state', oldState(conv.id, 'old-1', ['Halo', 'ada kopi?']))
      await state.storage.setAlarm(Date.now() + 60_000)
    })
    await answer('old-1')
    expect(await thread('old-1')).toEqual(['user: Halo', 'user: ada kopi?', 'assistant: Baik, Kak.'])
    expect(customerTexts(aiRequests[0])).toEqual(['Halo\nada kopi?'])
    await say('old-1', 'oke')
    await answer('old-1')
    expect(await thread('old-1')).toEqual(['user: Halo', 'user: ada kopi?', 'assistant: Baik, Kak.', 'user: oke', 'assistant: Baik, Kak.'])
  })

  it('stores it once and in order when a new message comes first', async () => {
    const conv = await conversation('old-2')
    // The global pause of v0.1.0 kept messages in the buffer without an alarm.
    await runInDurableObject(agentOf('old-2'), (_, state) => state.storage.put('agent_state', oldState(conv.id, 'old-2', ['Halo'])))
    await say('old-2', 'ada kopi?')
    expect(await thread('old-2')).toEqual(['user: Halo', 'user: ada kopi?'])
    await answer('old-2')
    expect(await thread('old-2')).toEqual(['user: Halo', 'user: ada kopi?', 'assistant: Baik, Kak.'])
    expect(customerTexts(aiRequests[0])).toEqual(['Halo\nada kopi?'])
  })

  it('migrates a database that has conversations and messages', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, { storage }) => {
      const { sql } = storage
      // Rewind to v0.1.0: the state before `sapabot_0005_inbound`.
      sql.exec('DROP INDEX IF EXISTS idx_sb_msg_cost')
      for (const column of ['auto_ref', 'send_error']) sql.exec(`ALTER TABLE sb_messages DROP COLUMN ${column}`)
      sql.exec("DELETE FROM _migrations WHERE name = 'sapabot_0005_inbound'")
      sql.exec("INSERT INTO sb_conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES ('c1', 'telegram', '1', 1, 2)")
      sql.exec(`INSERT INTO sb_messages (id, conversation_id, role, content, model_used, cost_usd, created_at)
        VALUES ('m1', 'c1', 'user', 'Halo', NULL, 0, 1), ('m2', 'c1', 'assistant', 'Hai', 'gpt-4o', 0.5, 2)`)
      applyMigrations(storage)
      expect(sql.exec('SELECT id, content, cost_usd, auto_ref, send_error FROM sb_messages ORDER BY created_at').toArray()).toEqual([
        { id: 'm1', content: 'Halo', cost_usd: 0, auto_ref: null, send_error: null },
        { id: 'm2', content: 'Hai', cost_usd: 0.5, auto_ref: null, send_error: null },
      ])
      expect(sql.exec<{ name: string }>('SELECT name FROM _migrations ORDER BY rowid DESC LIMIT 1').one().name).toBe('sapabot_0005_inbound')
      expect(migrations.some(migration => migration.name === 'sapabot_0005_inbound')).toBe(true)
    })
  })

  it('reads only paid answers to sum the month', async () => {
    const conv = await conversation('cost')
    const db = database(env)
    for (let i = 0; i < 30; i++) await db.sapabotAppendMessage({ conversationId: conv.id, role: 'user', content: `pesan ${i}` })
    await db.sapabotAppendMessage({ conversationId: conv.id, role: 'assistant', content: 'a', modelUsed: 'gpt-4o', costUsd: 0.25 })
    expect((await db.sapabotAiConfig()).monthSpentUsd).toBe(0.25)
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, { storage }) => {
      const cursor = storage.sql.exec('SELECT SUM(cost_usd) AS total FROM sb_messages WHERE created_at >= 0 AND cost_usd > 0')
      cursor.toArray()
      expect(cursor.rowsRead).toBeLessThan(5)
    })
  })
})
