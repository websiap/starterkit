// Incoming messages from webhook to answer: nothing lost, nothing stored or answered twice (SPEC 7.3 and 7.7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { applyMigrations, migrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { analyzePendingConversations } from './automation/insights'
import { hmacSha256Hex } from './channels/shared'
import { whatsAppMenu, type WhatsAppMenu } from './channels/whatsapp-menu'
import type { AgentBufferState } from './agent/agent'
import { numberedText } from './auto/decide'
import { NEW_MEMORY, type AutoMemory } from './auto/limits'
import type { PreviewResult, PreviewState } from './auto/preview'
import { customerNumber, type ChannelId, type ThreadMessage } from './contract'
import { receiveMessage } from './conversations'
import { inDatabase, saveTelegram, TELEGRAM_SECRET } from './testing'

type AiRequest = { messages: { role: string; content: string }[] }
type AiReply = string | { tool: string; args: unknown }

type Button = { text: string; callback_data: string }
/** What the bot sent, per channel in one shape: to whom, and the text as the customer reads it, options included. */
let sent: { chat_id: string; text: string; buttons?: Button[]; as?: 'button' | 'list' }[]
/** The Telegram chat that refuses messages. */
let refusedChat: string | null
/** What Telegram or WhatsApp does with a message that has buttons, in place of taking it. */
let onButtons: (() => Response) | null
/** The acknowledged Telegram presses: the id, the text shown, and how many messages were sent before it. */
let presses: { id: string; text?: string; sentBefore: number }[]
let aiRequests: AiRequest[]
/** Answers one AI request. A test replaces it to do something while the AI "works". */
let ai: (request: AiRequest) => AiReply | Promise<AiReply>
let updateId = 1
const SECRET = 'test-secret'
let cookie: string

beforeEach(async () => {
  sent = []
  refusedChat = null
  onButtons = null
  presses = []
  aiRequests = []
  ai = () => 'Baik, Kak.'
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://api.telegram.org/')) {
      if (url.endsWith('/answerCallbackQuery')) {
        const press = JSON.parse(String(init?.body)) as { callback_query_id: string; text?: string }
        presses.push({ id: press.callback_query_id, text: press.text, sentBefore: sent.length })
        // Telegram refuses presses that are too old.
        return Response.json({ ok: false, description: 'query is too old' }, { status: 400 })
      }
      const message = JSON.parse(String(init?.body)) as { chat_id: string; text: string; reply_markup?: { inline_keyboard: Button[][] } }
      if (message.chat_id === refusedChat) return Response.json({ ok: false, description: 'chat not found' }, { status: 400 })
      const rows = message.reply_markup?.inline_keyboard
      if (rows && onButtons) return onButtons()
      sent.push({
        chat_id: message.chat_id,
        text: rows ? `${message.text}\n\n${rows.map(row => row.map(button => button.text).join(' | ')).join('\n')}` : message.text,
        ...(rows && { buttons: rows.flat() }),
      })
      return Response.json({ ok: true })
    }
    if (url.startsWith('https://graph.facebook.com/')) {
      const { to, recipient, text, interactive } = JSON.parse(String(init?.body)) as {
        to?: string; recipient?: string; text: { body: string }; interactive?: WhatsAppMenu
      }
      // With both, Meta takes `to`.
      const chat_id = to ?? `recipient ${recipient}`
      if (chat_id === refusedChat) return Response.json({ error: { message: 'not allowed' } }, { status: 400 })
      if (interactive) {
        if (onButtons) return onButtons()
        const options = interactive.type === 'button' ? interactive.action.buttons.map(b => b.reply) : interactive.action.sections.flatMap(s => s.rows)
        sent.push({
          chat_id, text: `${interactive.body.text}\n\n${options.map(o => o.title).join('\n')}`,
          buttons: options.map(o => ({ text: o.title, callback_data: o.id })), as: interactive.type,
        })
      } else {
        sent.push({ chat_id, text: text.body })
      }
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
  await settings('agent', { 'sapabot.aiProvider': 'openai', 'sapabot.aiApiKey': 'sk-test' })
  await saveTelegram()
  await settings('sapabot-channels', {
    'sapabot.waPhoneNumberId': '1', 'sapabot.waAccessToken': 'wa-token', 'sapabot.waAppSecret': SECRET,
    'sapabot.gowaBaseUrl': 'https://gowa.example.com', 'sapabot.gowaWebhookSecret': SECRET,
  })
  await settings('agent', { 'sapabot.bufferSeconds': 60 })
})
afterEach(() => vi.unstubAllGlobals())

async function settings(section: string, changes: Record<string, unknown>) {
  const response = await call(section === 'agent' ? '/api/admin/sapabot/agent/settings' : `/api/admin/settings/${section}`, { method: 'PUT', cookie, body: { changes } })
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
    headers: { 'x-telegram-bot-api-secret-token': TELEGRAM_SECRET },
  })
/** A WhatsApp Cloud API delivery. Meta gives times in seconds, as text. */
async function sayWhatsApp(user: string, text: string, id: string, at = Date.now()) {
  return deliverWhatsApp({ messages: [{ from: user, id, timestamp: String(Math.floor(at / 1000)), type: 'text', text: { body: text } }] })
}
async function deliverWhatsApp(value: Record<string, unknown>) {
  const body = { entry: [{ changes: [{ value }] }] }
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
    await database(env).sapabotSetGlobalPause(true)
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
    // The provider charged it all the same.
    expect((await database(env).sapabotCostReport()).byPurpose).toMatchObject([{ purpose: 'answer', calls: 1, input_tokens: 100, output_tokens: 10 }])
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
})

/** Delivers a message as each channel does. */
const deliverOn: Record<ChannelId, (user: string, text: string, id: number) => Promise<Response>> = {
  telegram: say,
  whatsapp: (user, text, id) => sayWhatsApp(user, text, `wamid.${id}`),
  gowa: (user, text, id) => gowa({ chat_id: user, body: text }, `request-${id}`),
}

/** The whole of a conversation without auto replies: greetings, words that could be keywords, a burst, and spam. */
async function talkWithoutAutoReplies(channel: ChannelId, user: string) {
  const bursts = [['/start'], ['Halo'], ['mau refund, jam buka?'], ['harga', 'harga kopi berapa?', '1'], ['0'], ['menu'], ['menu'], ['menu']]
  let id = updateId += 100
  for (const burst of bursts) {
    for (const text of burst) expect((await deliverOn[channel](user, text, id++)).status).toBe(200)
    // Nothing is sent before the buffer ends.
    const before = sent.length
    await answer(user, channel)
    expect(sent.length - before).toBeLessThanOrEqual(1)
  }
  const conv = await conversation(user, channel)
  return {
    thread: await thread(user, channel),
    sent: sent.map(m => m.text),
    asked: aiRequests.map(request => customerTexts(request)!.at(-1)),
    marks: await inDatabase(({ sql }) => sql.exec('SELECT count(auto_ref) AS refs, count(send_error) AS errors FROM sb_messages').one()),
    paused: await database(env).sapabotIsConvPaused(conv.id),
  }
}
const AS_IN_V0_1_1 = {
  thread: [
    'user: /start', 'assistant: Baik, Kak.', 'user: Halo', 'assistant: Baik, Kak.', 'user: mau refund, jam buka?', 'assistant: Baik, Kak.',
    'user: harga', 'user: harga kopi berapa?', 'user: 1', 'assistant: Baik, Kak.', 'user: 0', 'assistant: Baik, Kak.',
    'user: menu', 'assistant: Baik, Kak.', 'user: menu', 'assistant: Baik, Kak.', 'user: menu',
  ],
  sent: Array.from({ length: 7 }, () => 'Baik, Kak.'),
  asked: ['/start', 'Halo', 'mau refund, jam buka?', 'harga\nharga kopi berapa?\n1', '0', 'menu', 'menu'],
  marks: { refs: 0, errors: 0 },
  paused: true,
}

/** Saves an entry through the API. */
async function entry(over: Record<string, unknown> = {}) {
  const body = { kind: 'reply', name: 'Harga', body: 'Mulai Rp15.000.', keywords: ['harga'], ...over }
  const response = await call('/api/sapabot/auto-replies', { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  return (await response.json<{ item: { id: number } }>()).item
}
/** Role, `auto_ref`, and `send_error` of every stored message. */
const marks = () => inDatabase(({ sql }) => [...sql.exec('SELECT role, auto_ref, send_error FROM sb_messages ORDER BY created_at, rowid').raw()])
const uses = (id: number) => inDatabase(({ sql }) => sql.exec<{ hits: number }>('SELECT hits FROM sb_auto_replies WHERE id = ?', id).one().hits)
/** Changes what the agent remembers of the conversation. */
const remember = (user: string, change: (auto: AutoMemory) => AutoMemory, channel?: string) => runInDurableObject(agentOf(user, channel), async (_, { storage }) => {
  const state = await storage.get<AgentBufferState>('agent_state')
  await storage.put('agent_state', { ...state, auto: change(state!.auto) })
})
/** As if this time passed since the last fixed reply. */
const later = (user: string, ms: number, channel?: string) => remember(user, auto => ({
  ...auto, last: auto.last && { ...auto.last, at: auto.last.at - ms },
  found: auto.found && { ...auto.found, at: auto.found.at - ms }, sentAt: auto.sentAt.map(at => at - ms),
  menu: auto.menu && { ...auto.menu, expiresAt: auto.menu.expiresAt - ms },
}), channel)

describe('auto replies', () => {
  const channels = Object.keys(deliverOn) as ChannelId[]

  it.each(channels)('changes nothing on %s without entries: the same as v0.1.1', async channel => {
    expect(await talkWithoutAutoReplies(channel, `plain-${channel}`)).toEqual(AS_IN_V0_1_1)
  })

  it('changes nothing for texts that match no entry, and for entries that are switched off', async () => {
    await entry({ keywords: ['alamat'] })
    await entry({ keywords: ['harga', 'menu'], isWelcome: true, enabled: false })
    await entry({ kind: 'menu', keywords: ['menu', 'halo'], matchMode: 'exact', enabled: false, options: [{ label: 'Tim', action: 'human' }] })
    expect(await talkWithoutAutoReplies('telegram', 'plain-off')).toEqual(AS_IN_V0_1_1)
  })

  it.each(channels)('sends a fixed reply on %s during the webhook call, as saved, in one message, and without AI (TC-03)', async channel => {
    const body = `*Harga* kopi_susu <b>Rp15.000</b>\n\n${'Paragraf panjang. '.repeat(120)}\n\n  - akhir`
    const { id } = await entry({ body })
    await deliverOn[channel](`fixed-${channel}`, 'Berapa HARGA-nya? harga kopi', 601)
    expect(sent).toEqual([{ chat_id: `fixed-${channel}`, text: body }])
    expect(await answer(`fixed-${channel}`, channel)).toBe(false)
    expect(aiRequests).toEqual([])
    expect(await marks()).toEqual([['user', `reply:${id}`, null], ['assistant', `reply:${id}`, null]])
    expect(await uses(id)).toBe(1)
  })

  it.each(channels)('sends and counts one reply for a %s message that is delivered twice (TC-17)', async channel => {
    const { id } = await entry()
    const user = `fixed-twice-${channel}`
    const once = () => deliverOn[channel](user, 'harga?', 611)
    expect((await Promise.all([once(), once()])).map(r => r.status)).toEqual([200, 200])
    expect((await once()).status).toBe(200)
    expect(sent.map(m => m.text)).toEqual(['Mulai Rp15.000.'])
    expect(await thread(user, channel)).toEqual(['user: harga?', 'assistant: Mulai Rp15.000.'])
    expect(await uses(id)).toBe(1)
  })

  it('sends the reply on the retry when the agent stopped after storing it, and counts it once', async () => {
    const { id } = await entry({ isWelcome: true })
    for (const [user, text] of [['fixed-stop', 'harga?'], ['fixed-stop-first', 'Halo, ada kopi?']] as const) {
      sent = []
      await runInDurableObject(agentOf(user), (_, { storage }) => { vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('restarted')) })
      expect((await say(user, text, 621)).status).toBe(500)
      expect(sent).toEqual([])
      expect((await say(user, text, 621)).status).toBe(200)
      expect(sent.map(m => m.text)).toEqual(['Mulai Rp15.000.'])
      expect(await thread(user)).toEqual([`user: ${text}`, 'assistant: Mulai Rp15.000.'])
    }
    expect(await uses(id)).toBe(2)
    // The question in the first message still reaches the AI.
    expect(await answer('fixed-stop-first')).toBe(true)
    expect(aiRequests).toHaveLength(1)

    // Much later the agent has forgotten the delivery: that reply was sent long ago.
    await runInDurableObject(agentOf('fixed-stop'), (_, { storage }) => storage.deleteAll())
    await inDatabase(({ sql }) => sql.exec('UPDATE sb_messages SET created_at = created_at - 660000'))
    sent = []
    await say('fixed-stop', 'harga?', 621)
    expect(sent).toEqual([])
    expect(await answer('fixed-stop')).toBe(false)
  })

  it('stores nothing at all when storing the reply fails, so the retry is a first message again', async () => {
    await entry({ isWelcome: true, keywords: [] })
    await inDatabase(({ sql }) => sql.exec("CREATE TRIGGER broken BEFORE INSERT ON sb_messages WHEN NEW.role = 'assistant' BEGIN SELECT RAISE(ABORT, 'down'); END"))
    expect((await say('fixed-down', 'Halo', 631)).status).toBe(500)
    expect(await inDatabase(({ sql }) => sql.exec('SELECT (SELECT count(*) FROM sb_messages) + (SELECT count(*) FROM sb_conversations) AS n').one().n)).toBe(0)
    await inDatabase(({ sql }) => sql.exec('DROP TRIGGER broken'))
    expect((await say('fixed-down', 'Halo', 631)).status).toBe(200)
    expect(await thread('fixed-down')).toEqual(['user: Halo', 'assistant: Mulai Rp15.000.'])
    expect(sent).toHaveLength(1)
  })

  it.each(['conversation', 'global'])('sends nothing under a %s pause, and counts nothing (TC-07)', async kind => {
    const { id } = await entry({ isWelcome: true })
    const user = `fixed-paused-${kind}`
    if (kind === 'global') await database(env).sapabotSetGlobalPause(true)
    else await database(env).sapabotSetConvPaused((await conversation(user)).id, Date.now() + 60_000)
    await say(user, 'harga?')
    expect(await answer(user)).toBe(false)
    expect(sent).toEqual([])
    expect(await thread(user)).toEqual(['user: harga?'])
    expect(await uses(id)).toBe(0)
  })

  it('keeps the reason of a refused send, does not try again, and goes on with the next message', async () => {
    await entry()
    refusedChat = 'fixed-refused'
    expect((await say('fixed-refused', 'harga?', 641)).status).toBe(200)
    await say('fixed-refused', 'harga?', 641)
    const rows = (await marks()).map(([role, , error]) => [role, error])
    expect(rows).toEqual([['user', null], ['assistant', expect.stringContaining('chat not found')]])
    expect(JSON.stringify(rows)).not.toContain('123:ABC')
    refusedChat = null
    await say('fixed-refused', 'ada kopi?')
    await answer('fixed-refused')
    expect(sent.map(m => m.text)).toEqual(['Baik, Kak.'])
  })

  it('keeps the reason of a refused AI answer, and of a refused daily-limit text', async () => {
    refusedChat = 'ai-refused'
    const { id } = await conversation('ai-refused')
    await say('ai-refused', 'ada kopi?')
    await answer('ai-refused')
    const refused = ['assistant', null, expect.stringContaining('chat not found')]
    expect(await marks()).toEqual([['user', null, null], refused])
    expect(JSON.stringify(await marks())).not.toContain('123:ABC')

    for (let i = 0; i < 59; i++) await database(env).sapabotAppendMessage({ conversationId: id, role: 'assistant', content: `jawaban ${i}`, modelUsed: 'gpt-4o-mini' })
    await say('ai-refused', 'dan sekarang?')
    await answer('ai-refused')
    expect(aiRequests).toHaveLength(1)
    expect((await marks()).at(-1)).toEqual(refused)

    refusedChat = null
    await conversation('ai-sent')
    await say('ai-sent', 'ada kopi?')
    await answer('ai-sent')
    expect((await marks()).at(-1)).toEqual(['assistant', null, null])
  })

  it('says so when the channel does not answer in time', async () => {
    await entry()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort(new DOMException('late', 'TimeoutError')))
    vi.stubGlobal('fetch', async (_: unknown, init?: RequestInit) => { init?.signal?.throwIfAborted(); return Response.json({}) })
    await sayWhatsApp('fixed-slow', 'harga?', 'wamid.slow')
    expect(timeout).toHaveBeenCalledWith(15_000)
    timeout.mockRestore()
    expect((await marks()).at(-1)![2]).toBe('Kanal tidak menjawab dalam 15 detik.')
  })

  it('answers a repeated question once: the same entry within 30 seconds, the same text within 5 (TC-04)', async () => {
    const { id } = await entry({ isWelcome: true })
    for (const text of ['harga', 'harga berapa', 'harga']) await say('fixed-again', text)
    expect(await thread('fixed-again')).toEqual(['user: harga', 'assistant: Mulai Rp15.000.', 'user: harga berapa', 'user: harga'])
    expect(await uses(id)).toBe(1)
    expect(await answer('fixed-again')).toBe(false)

    // "Halo" twice is one greeting, not a second message for the AI.
    for (const text of ['Halo', 'halo!']) await say('fixed-hello', text)
    expect(await answer('fixed-hello')).toBe(false)
    expect(sent).toHaveLength(2)
    expect(aiRequests).toEqual([])
  })

  it('answers the same question again after another fixed reply (TC-04)', async () => {
    await entry()
    await entry({ name: 'Alamat', keywords: ['alamat'], body: 'Jalan Melati 1.' })
    for (const text of ['harga', 'alamat', 'harga berapa', 'harga']) await say('fixed-between', text)
    expect(sent.map(m => m.text)).toEqual(['Mulai Rp15.000.', 'Jalan Melati 1.', 'Mulai Rp15.000.'])
  })

  it('answers a keyword at once, and lets the AI answer the text that was waiting (TC-05)', async () => {
    await entry()
    await say('fixed-wait', 'Bisa kirim ke Bali?')
    await say('fixed-wait', 'harga?')
    expect(sent.map(m => m.text)).toEqual(['Mulai Rp15.000.'])
    expect(await answer('fixed-wait')).toBe(true)
    expect(sent.map(m => m.text)).toEqual(['Mulai Rp15.000.', 'Baik, Kak.'])
    // The AI answers the open question last, and knows what was said meanwhile.
    expect(aiRequests[0]!.messages.filter(m => m.role !== 'system').map(m => m.content)).toEqual(['harga?', 'Mulai Rp15.000.', 'Bisa kirim ke Bali?'])
  })

  it('welcomes a new customer once, and leaves a question in that message to the AI (TC-10)', async () => {
    const welcome = await entry({ isWelcome: true, keywords: [], body: 'Selamat datang!' })
    await entry({ name: 'Harga' })
    const first = async (user: string, text: string) => {
      sent = []
      await say(user, text)
      const now = sent.map(m => m.text)
      return { now, ai: await answer(user) }
    }
    expect(await first('new-1', 'Halo')).toEqual({ now: ['Selamat datang!'], ai: false })
    expect(await first('new-1', 'Halo kak, mau tanya')).toEqual({ now: [], ai: true })
    expect(await first('new-2', 'Halo, ada stok kopi?')).toEqual({ now: ['Selamat datang!'], ai: true })
    expect(await thread('new-2')).toEqual(['user: Halo, ada stok kopi?', 'assistant: Selamat datang!', 'assistant: Baik, Kak.'])
    expect(customerTexts(aiRequests.at(-1))).toEqual(['Halo, ada stok kopi?'])
    expect(await first('new-3', 'harga?')).toEqual({ now: ['Mulai Rp15.000.'], ai: false })
    expect(await first('new-1', '/start')).toEqual({ now: ['Selamat datang!'], ai: false })
    await conversation('known')
    expect(await first('known', 'Halo')).toEqual({ now: [], ai: true })
    expect(await uses(welcome.id)).toBe(3)
  })

  it('sends a message with an escalation keyword to the AI (TC-09)', async () => {
    await entry({ keywords: ['jam buka'], isWelcome: true })
    await say('fixed-refund', 'mau refund, jam buka?')
    expect(sent).toEqual([])
    expect(await answer('fixed-refund')).toBe(true)
  })

  it('does not take repeated questions with a fixed reply for spam', async () => {
    await entry()
    for (let i = 0; i < 4; i++) {
      await say('fixed-spam', 'harga')
      await later('fixed-spam', 31_000)
    }
    expect(sent).toHaveLength(4)
    // A fixed reply does not answer the text that waits for the AI: three times is still one burst.
    for (let i = 0; i < 3; i++) {
      await say('fixed-burst', 'ada diskon?')
      await say('fixed-burst', 'harga')
      await later('fixed-burst', 31_000)
    }
    expect(await database(env).sapabotIsConvPaused((await conversation('fixed-burst')).id)).toBe(false)
    // For the AI the rule holds as before, whatever fixed replies came between.
    for (const paused of [false, false, true]) {
      await say('fixed-spam', 'ada promo?')
      await say('fixed-spam', 'harga')
      await answer('fixed-spam')
      await later('fixed-spam', 31_000)
      expect(await database(env).sapabotIsConvPaused((await conversation('fixed-spam')).id)).toBe(paused)
    }
  })

  it('pauses for an hour at the 11th fixed reply in a minute, without sending it (TC-24)', async () => {
    for (let i = 0; i < 11; i++) await entry({ name: `E${i}`, keywords: [`kata${i}`], body: `isi ${i}` })
    for (let i = 0; i < 11; i++) await say('fixed-loop', `kata${i}`)
    expect(sent).toHaveLength(10)
    const { paused_until } = await conversation('fixed-loop')
    expect(paused_until! - Date.now()).toBeGreaterThan(59 * 60_000)
    expect(paused_until! - Date.now()).toBeLessThanOrEqual(60 * 60_000)
    expect((await thread('fixed-loop')).at(-1)).toBe('user: kata10')
  })

  it('sends the daily-limit text as the 100th fixed reply of a day, and pauses for 12 hours (TC-24)', async () => {
    const { id } = await entry()
    await say('fixed-day', 'harga')
    await remember('fixed-day', auto => ({ ...auto, last: null, found: null, sentAt: Array.from({ length: 98 }, (_, i) => Date.now() - 3_600_000 + i) }))
    await say('fixed-day', 'harga')
    await later('fixed-day', 61_000)
    await say('fixed-day', 'harga')
    expect(sent.map(m => m.text)).toEqual(['Mulai Rp15.000.', 'Mulai Rp15.000.', expect.stringContaining('Batas percakapan harian sudah tercapai')])
    expect((await conversation('fixed-day')).paused_until! - Date.now()).toBeGreaterThan(11 * 3_600_000)
    expect(await uses(id)).toBe(2)
    expect((await marks()).at(-1)![1]).toBe('limit')
  })

  it('reads no entry from the tables for the second message, uses an edit at once, and writes at most 13 rows (TC-31)', async () => {
    const { id } = await entry({ keywords: ['harga'] })
    await inDatabase(({ sql }) => sql.exec(`WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n WHERE i < 100)
      INSERT INTO sb_auto_replies (kind, name, body, match_mode, keywords_json, is_welcome, position, enabled, updated_at)
      SELECT 'reply', 'R' || i, 'x', 'word', '["kata' || i || '"]', 0, i, 1, 0 FROM n`))
    await conversation('fixed-cost')
    /** Runs one message in the database, and counts the rows of every statement. */
    const receive = (text: string) => inDatabase(storage => {
      const { sql } = storage
      const statements: { query: string; cursor: { rowsRead: number; rowsWritten: number } }[] = []
      const exec = sql.exec.bind(sql)
      const spy = vi.spyOn(sql, 'exec').mockImplementation(((query: string, ...values: unknown[]) => {
        const cursor = exec(query, ...values)
        statements.push({ query, cursor })
        return cursor
      }) as typeof sql.exec)
      const { replies } = receiveMessage(storage, { channel: 'telegram', channelUserId: 'fixed-cost', content: text, typed: true, auto: NEW_MEMORY }, true)
      spy.mockRestore()
      const sum = (key: 'rowsRead' | 'rowsWritten', of = statements) => of.reduce((total, { cursor }) => total + cursor[key], 0)
      return {
        replies: replies.map(r => r.text), read: sum('rowsRead'), written: sum('rowsWritten'),
        entriesRead: sum('rowsRead', statements.filter(s => /SELECT.*sb_auto_/s.test(s.query))),
      }
    })
    expect((await receive('harga')).entriesRead).toBeGreaterThanOrEqual(100)
    const second = await receive('kata99')
    expect(second).toMatchObject({ replies: ['x'], entriesRead: 0 })
    expect(second.written).toBeGreaterThan(5)
    expect(second.written).toBeLessThanOrEqual(13)
    expect(second.read).toBeLessThan(20)
    await call(`/api/sapabot/auto-replies/${id}`, { method: 'PUT', cookie, body: { kind: 'reply', name: 'Harga', body: 'Baru.', keywords: ['harga'] } })
    expect((await receive('harga')).replies).toEqual(['Baru.'])
  })
})

/** Main opens Produk and Jam buka; Produk opens Kopi. */
async function shop() {
  const coffee = await entry({ name: 'Kopi', keywords: [], body: 'Arabika Rp20.000.' })
  const products = await entry({ kind: 'menu', name: 'Produk', keywords: [], body: 'Produk kami:', options: [{ label: 'Kopi', action: 'open', targetId: coffee.id }] })
  const hours = await entry({ name: 'Jam buka', keywords: ['jam buka'], body: 'Buka 08.00.' })
  const options = [
    { label: 'Produk', action: 'open', targetId: products.id }, { label: 'Jam buka', action: 'open', targetId: hours.id },
    { label: 'Tanya AI', action: 'ai' }, { label: 'Hubungi tim', action: 'human' },
  ]
  const main = await entry({ kind: 'menu', name: 'Menu utama toko', keywords: ['menu'], matchMode: 'exact', isWelcome: true, body: 'Ada yang bisa dibantu?', options })
  return { coffee, products, hours, main }
}
const MAIN = 'Ada yang bisa dibantu?\n\n1. Produk\n2. Jam buka\n3. Tanya AI\n4. Hubungi tim'
const PRODUCTS = 'Produk kami:\n\n1. Kopi\n0. Kembali'
const COFFEE = 'Arabika Rp20.000.\n\n0. Kembali'
const HOURS = 'Buka 08.00.\n\n0. Kembali'

describe('menus', () => {
  const channels = Object.keys(deliverOn) as ChannelId[]
  /** Writes, and gives what the bot sent back at once. */
  const tell = async (user: string, text: string, channel: ChannelId = 'gowa') => {
    const before = sent.length
    expect((await deliverOn[channel](user, text, updateId++)).status).toBe(200)
    return sent.slice(before).map(m => m.text)
  }

  it.each(channels)('works by typing alone on %s: a submenu, a reply, back, and the main menu (TC-12, TC-20)', async channel => {
    const { coffee, products, main } = await shop()
    const user = `menu-${channel}`
    const says = ['Halo', '1', '1.', '0', '0', 'jam buka']
    const answers = [MAIN, PRODUCTS, COFFEE, PRODUCTS, MAIN, HOURS]
    for (const [i, text] of says.entries()) {
      expect(await tell(user, text, channel)).toEqual([answers[i]])
      await later(user, 6_000, channel)
    }
    expect(await answer(user, channel)).toBe(false)
    expect(aiRequests).toEqual([])
    // The Inbox shows what the customer read.
    expect(await thread(user, channel)).toEqual(says.flatMap((text, i) => [`user: ${text}`, `assistant: ${answers[i]}`]))
    expect((await marks()).slice(2, 4).map(row => row[1])).toEqual([expect.stringMatching(/^option:\d+$/), `menu:${products.id}`])
    expect([await uses(main.id), await uses(coffee.id)]).toEqual([2, 1])
  })

  it('takes a choice typed twice as one, and four slow ones not for spam (TC-04, TC-24)', async () => {
    await shop()
    await tell('menu-fast', 'menu')
    expect([await tell('menu-fast', '2'), await tell('menu-fast', '2')]).toEqual([[HOURS], []])
    for (let i = 0; i < 4; i++) {
      await later('menu-fast', 6_000, 'gowa')
      expect(await tell('menu-fast', '2')).toEqual([HOURS])
    }
    const { id } = await conversation('menu-fast', 'gowa')
    expect(await database(env).sapabotIsConvPaused(id)).toBe(false)
  })

  it('sends a text that is no choice to the AI, and a number after its answer as well (TC-11, TC-13)', async () => {
    await shop()
    await tell('menu-ai', 'menu')
    ai = () => 'Mau 1 atau 2 bungkus?'
    expect(await tell('menu-ai', 'mau pesan kopi')).toEqual([])
    await answer('menu-ai', 'gowa')
    expect(await tell('menu-ai', '2')).toEqual([])
    await answer('menu-ai', 'gowa')
    expect(customerTexts(aiRequests.at(-1))!.at(-1)).toBe('2')
  })

  it('keeps the first menu open until the AI has answered the question that came with it (TC-10)', async () => {
    await shop()
    expect(await tell('menu-first', 'Halo, ada stok kopi?')).toEqual([MAIN])
    expect(await tell('menu-first', '1')).toEqual([PRODUCTS])
    await answer('menu-first', 'gowa')
    expect(customerTexts(aiRequests[0])!.at(-1)).toBe('Halo, ada stok kopi?')
    // The AI spoke last, so this number is for it.
    await later('menu-first', 6_000, 'gowa')
    expect(await tell('menu-first', '1')).toEqual([])
  })

  it('closes the menu in a pause, and when the team wrote after it (TC-07)', async () => {
    await shop()
    const db = database(env)
    await tell('menu-pause', 'menu')
    const { id } = await conversation('menu-pause', 'gowa')
    await db.sapabotSetConvPaused(id, Date.now() + 60_000)
    expect(await tell('menu-pause', '2')).toEqual([])
    await db.sapabotSetConvPaused(id, null)
    expect(await tell('menu-pause', '2')).toEqual([])
    await answer('menu-pause', 'gowa')

    await later('menu-pause', 31_000, 'gowa')
    expect(await tell('menu-pause', 'menu')).toEqual([MAIN])
    expect((await call(`/api/sapabot/inbox/${id}/reply`, { method: 'POST', cookie, body: { text: 'Mau yang 1 atau 2?' } })).status).toBe(200)
    await db.sapabotSetConvPaused(id, null)
    expect(await tell('menu-pause', '2')).toEqual([])
    expect(await answer('menu-pause', 'gowa')).toBe(true)
  })

  it('sends an expired menu again, and uses an edit at once (TC-13, TC-14)', async () => {
    const { main, hours } = await shop()
    await tell('menu-late', 'menu')
    await later('menu-late', 31 * 60_000, 'gowa')
    expect(await tell('menu-late', '2')).toEqual(['Menu tadi sudah tidak aktif. Silakan pilih lagi.', MAIN])
    expect(await call(`/api/sapabot/auto-replies/${hours.id}`, { method: 'PATCH', cookie, body: { enabled: false } })).toHaveProperty('status', 200)
    await later('menu-late', 6_000, 'gowa')
    const without = 'Ada yang bisa dibantu?\n\n1. Produk\n2. Tanya AI\n3. Hubungi tim'
    expect(await tell('menu-late', '2')).toEqual(['Pilihan ini sudah tidak tersedia.', without])
    expect((await marks()).slice(-3).map(row => row[1])).toEqual([expect.stringMatching(/^option:/), 'notice', `menu:${main.id}`])
  })

  it('gives a retry the same answer when the agent stopped after storing it', async () => {
    await shop()
    await tell('menu-retry', 'menu')
    const choose = () => gowa({ chat_id: 'menu-retry', body: '1' }, 'request-retry')
    await runInDurableObject(agentOf('menu-retry', 'gowa'), (_, { storage }) => {
      vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('restarted'))
    })
    expect((await choose()).status).toBe(500)
    expect((await choose()).status).toBe(200)
    expect(sent.map(m => m.text)).toEqual([MAIN, PRODUCTS])
    expect(await tell('menu-retry', '0')).toEqual([MAIN])
    expect(await thread('menu-retry', 'gowa')).toHaveLength(6)
  })
})

describe('buttons on Telegram', () => {
  let pressId = 1
  /** Presses a button of a message of the bot. `label` is what the button says; a message that is too old has no buttons. */
  const press = async (user: string, data: string | undefined, { label, chat = 'private', update = updateId++ }: { label?: string; chat?: string; update?: number } = {}) => {
    const id = `press-${pressId++}`
    const before = sent.length
    const response = await call('/api/webhooks/telegram', {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': TELEGRAM_SECRET },
      body: {
        update_id: update,
        callback_query: {
          id, data, from: { id: user, first_name: 'Rani' },
          message: { chat: { id: user, type: chat }, reply_markup: label && { inline_keyboard: [[{ text: label, callback_data: data }]] } },
        },
      },
    })
    expect(response.status).toBe(200)
    // Always acknowledged, and before anything is sent.
    expect(presses.at(-1)).toMatchObject({ id, sentBefore: before })
    return sent.slice(before).map(m => m.text)
  }
  /** Presses the button that says this on the last message. */
  const pressLabel = (user: string, label: string) => {
    const button = sent.at(-1)!.buttons!.find(b => b.text === label)!
    return press(user, button.callback_data, { label })
  }
  const stored = () => inDatabase(({ sql }) => [...sql.exec("SELECT content, auto_ref FROM sb_messages WHERE role = 'user' ORDER BY created_at, rowid").raw()])

  it('sends one button per row, and takes presses like typed choices (TC-12, TC-18)', async () => {
    const { main } = await shop()
    await say('press-shop', 'menu')
    expect(sent.at(-1)!.text).toBe(MAIN)
    expect(sent.at(-1)!.buttons!.map(b => b.callback_data)).toEqual(Array.from({ length: 4 }, () => expect.stringMatching(/^option:\d+$/)))
    expect(await pressLabel('press-shop', '1. Produk')).toEqual([PRODUCTS])
    expect(await pressLabel('press-shop', '1. Kopi')).toEqual([COFFEE])
    expect(await pressLabel('press-shop', '0. Kembali')).toEqual([PRODUCTS])
    expect(await pressLabel('press-shop', '0. Kembali')).toEqual([MAIN])
    // A number still works between presses.
    await say('press-shop', '2')
    expect(sent.at(-1)!.text).toBe(HOURS)
    expect((await stored()).slice(1)).toEqual([
      ['Produk', expect.stringMatching(/^option:/)], ['Kopi', expect.stringMatching(/^option:/)],
      ['Kembali', expect.stringMatching(/^back:/)], ['Kembali', `back:${main.id}`], ['2', expect.stringMatching(/^option:/)],
    ])
    expect(await thread('press-shop')).toContain(`assistant: ${PRODUCTS}`)
    expect(presses.every(p => p.text === undefined)).toBe(true)
    expect(aiRequests).toEqual([])
  })

  it('acknowledges a press that is delivered twice, without a second answer (TC-17, TC-18)', async () => {
    await shop()
    await say('press-twice', 'menu')
    const { callback_data } = sent.at(-1)!.buttons![0]!
    expect(await press('press-twice', callback_data, { label: '1. Produk', update: 90_001 })).toEqual([PRODUCTS])
    expect(await press('press-twice', callback_data, { label: '1. Produk', update: 90_001 })).toEqual([])
    // An impatient second tap is a press of its own.
    expect(await press('press-twice', callback_data, { label: '1. Produk' })).toEqual([])
    expect(await stored()).toHaveLength(3)
  })

  it('takes a button of any age, and says when its option is gone (TC-14, TC-18)', async () => {
    const { main, hours } = await shop()
    await say('press-old', 'menu')
    const [products, hoursButton] = sent.at(-1)!.buttons!
    // The agent remembers nothing of this menu.
    await remember('press-old', () => NEW_MEMORY)
    expect(await press('press-old', products!.callback_data)).toEqual([PRODUCTS])
    await call(`/api/sapabot/auto-replies/${hours.id}`, { method: 'PATCH', cookie, body: { enabled: false } })
    const gone = ['Pilihan ini sudah tidak tersedia.', MAIN.replace('2. Jam buka\n3. Tanya AI\n4.', '2. Tanya AI\n3.')]
    await later('press-old', 6_000)
    await remember('press-old', auto => ({ ...auto, menu: null }))
    expect(await press('press-old', hoursButton!.callback_data, { label: '2. Jam buka' })).toEqual(gone)
    expect(await press('press-old', 'option:999', { label: '7. Sudah dihapus' })).toEqual(gone)
    expect(await press('press-old', 'other-bot')).toEqual(gone)
    expect(await press('press-old', undefined)).toEqual(gone)
    expect((await stored()).slice(1).map(row => row[0])).toEqual(['Produk', 'Jam buka', 'Sudah dihapus', '(tombol menu)', '(tombol menu)'])
    expect(await uses(main.id)).toBe(5)
  })

  it('tells the customer that the team has the conversation (TC-07, TC-18)', async () => {
    await shop()
    await say('press-paused', 'menu')
    const [products, , , team] = sent.at(-1)!.buttons!
    // The press that calls the team gets its text, not this notice.
    expect(await press('press-paused', team!.callback_data, { label: '4. Hubungi tim' })).toEqual(['Baik, tim kami akan membalas di sini.'])
    expect(presses.at(-1)!.text).toBeUndefined()
    expect(await press('press-paused', products!.callback_data, { label: '1. Produk' })).toEqual([])
    expect(presses.at(-1)!.text).toBe('Tim kami sedang menangani percakapan ini.')
    expect((await stored()).at(-1)).toEqual(['Produk', null])
  })

  it('only acknowledges a press in a group (TC-18)', async () => {
    await shop()
    expect(await press('-100123', 'option:1', { chat: 'supergroup' })).toEqual([])
    expect(await stored()).toEqual([])
  })

  it('sends numbered text once when the buttons are refused, and repeats nothing after a timeout (TC-21)', async () => {
    await shop()
    onButtons = () => Response.json({ ok: false, description: 'BUTTON_DATA_INVALID' }, { status: 400 })
    await say('press-refused', 'menu')
    expect(sent).toEqual([{ chat_id: 'press-refused', text: MAIN }])
    expect((await marks()).at(-1)![2]).toBeNull()

    refusedChat = 'press-refused-2'
    await say('press-refused-2', 'menu')
    expect((await marks()).at(-1)![2]).toContain('chat not found')

    for (const [user, failure, reason] of [
      ['press-timeout', () => { throw new DOMException('late', 'TimeoutError') }, 'Kanal tidak menjawab dalam 15 detik.'],
      ['press-down', () => new Response('down', { status: 502 }), 'Telegram sendMessage HTTP 502: down'],
    ] as const) {
      onButtons = failure
      await say(user, 'menu')
      expect((await marks()).at(-1)![2]).toBe(reason)
    }
    expect(sent).toHaveLength(1)
  })
})

describe('buttons and lists on WhatsApp', () => {
  /** Presses a button or a list row, as Meta reports it, with a phone number or a user id. */
  const press = async (user: string, id: string, title: string, message = `wamid.${updateId++}`) => {
    const before = sent.length
    const response = await deliverWhatsApp({
      messages: [{
        ...(user.includes('.') ? { from_user_id: user } : { from: user }), id: message, timestamp: String(Math.floor(Date.now() / 1000)), type: 'interactive',
        interactive: sent.at(-1)?.as === 'list' ? { type: 'list_reply', list_reply: { id, title } } : { type: 'button_reply', button_reply: { id, title } },
      }],
    })
    expect(response.status).toBe(200)
    return sent.slice(before).map(m => m.text)
  }
  const pressLabel = (user: string, title: string) => press(user, sent.at(-1)!.buttons!.find(b => b.text === title)!.callback_data, title)

  it('uses reply buttons when all fits, and a list otherwise (TC-19)', () => {
    const rows = (labels: string[]) => labels.map((label, i) => ({ key: String(i + 1), label, ref: `option:${i + 1}` }))
    const short = rows(['Harga', 'Jam buka', 'x'.repeat(17)])
    expect(whatsAppMenu({ body: 'x'.repeat(1024), rows: short })).toEqual({
      type: 'button', body: { text: 'x'.repeat(1024) },
      action: { buttons: [['option:1', '1. Harga'], ['option:2', '2. Jam buka'], ['option:3', `3. ${'x'.repeat(17)}`]].map(([id, title]) => ({ type: 'reply', reply: { id, title } })) },
    })
    expect(whatsAppMenu({ body: 'Menu', rows: rows(['a', 'b', 'c', 'd']) })).toEqual({
      type: 'list', body: { text: 'Menu' },
      action: { button: 'Lihat pilihan', sections: [{ title: 'Pilihan', rows: ['a', 'b', 'c', 'd'].map((label, i) => ({ id: `option:${i + 1}`, title: `${i + 1}. ${label}` })) }] },
    })
    expect(whatsAppMenu({ body: 'x'.repeat(1025), rows: short }).type).toBe('list')
    expect(whatsAppMenu({ body: 'Menu', rows: rows(['x'.repeat(18)]) }).type).toBe('list')
  })

  it.each(['6281200000019', 'ID.press'])('takes buttons and list rows like typed choices, for %s (TC-12, TC-19)', async user => {
    await shop()
    if (user.startsWith('ID')) await deliverWhatsApp({ messages: [{ from_user_id: user, id: `wamid.${updateId++}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'menu' } }] })
    else await sayWhatsApp(user, 'menu', `wamid.${updateId++}`)
    expect(sent.at(-1)).toMatchObject({ text: MAIN, as: 'list', chat_id: user.startsWith('ID') ? `recipient ${user}` : user })
    expect(await pressLabel(user, '1. Produk')).toEqual([PRODUCTS])
    expect(sent.at(-1)!.as).toBe('button')
    expect(await pressLabel(user, '1. Kopi')).toEqual([COFFEE])
    expect(await pressLabel(user, '0. Kembali')).toEqual([PRODUCTS])
    expect((await thread(user, 'whatsapp')).filter(line => line.startsWith('user'))).toEqual(['user: menu', 'user: Produk', 'user: Kopi', 'user: Kembali'])
    expect(aiRequests).toEqual([])
  })

  it('answers a press that is delivered twice once, and reads a button of another sender as text (TC-17)', async () => {
    await shop()
    await sayWhatsApp('6281200000020', 'menu', 'wamid.menu')
    const { callback_data } = sent.at(-1)!.buttons![0]!
    expect(await press('6281200000020', callback_data, '1. Produk', 'wamid.press')).toEqual([PRODUCTS])
    expect(await press('6281200000020', callback_data, '1. Produk', 'wamid.press')).toEqual([])
    expect(await press('6281200000020', 'promo-1', 'Jam buka?')).toEqual([HOURS.split('\n')[0]])
    expect(await thread('6281200000020', 'whatsapp')).toContain('user: Jam buka?')
    // A button of any age works, by its id: the agent remembers nothing of the menu.
    await remember('6281200000020', () => NEW_MEMORY, 'whatsapp')
    expect(await press('6281200000020', callback_data, '1. Produk')).toEqual([PRODUCTS])
  })

  it('has room for eight options and both ways back', async () => {
    const reply = await entry({ name: 'Isi', keywords: [], body: 'Isi.' })
    const options = Array.from({ length: 8 }, (_, i) => ({ label: `Pilihan nomor ke-${i + 1}xx`, action: 'open', targetId: reply.id }))
    const deep = await entry({ kind: 'menu', name: 'Dalam', keywords: [], body: 'Dalam', options })
    const middle = await entry({ kind: 'menu', name: 'Tengah', keywords: [], body: 'Tengah', options: [{ label: 'Dalam', action: 'open', targetId: deep.id }] })
    await entry({ kind: 'menu', name: 'Atas', keywords: ['atas'], body: 'Atas', options: [{ label: 'Tengah', action: 'open', targetId: middle.id }] })
    await sayWhatsApp('6281200000021', 'atas', 'wamid.top')
    await pressLabel('6281200000021', '1. Tengah')
    await pressLabel('6281200000021', '1. Dalam')
    const { as, buttons } = sent.at(-1)!
    expect(as).toBe('list')
    expect(buttons).toHaveLength(10)
    expect(buttons!.slice(-2).map(b => b.text)).toEqual(['0. Kembali', '00. Menu utama'])
    expect(Math.max(...buttons!.map(b => b.text.length))).toBeLessThanOrEqual(24)
  })

  it('sends numbered text once when Meta refuses the buttons (TC-21)', async () => {
    await shop()
    onButtons = () => Response.json({ error: { message: 'not supported' } }, { status: 400 })
    await sayWhatsApp('6281200000022', 'menu', 'wamid.refused')
    expect(sent).toEqual([{ chat_id: '6281200000022', text: MAIN }])
    refusedChat = '6281200000023'
    await sayWhatsApp(refusedChat, 'menu', 'wamid.refused2')
    expect((await marks()).at(-1)![2]).toContain('WhatsApp Cloud API HTTP 400')
    onButtons = () => new Response('down', { status: 500 })
    await sayWhatsApp('6281200000024', 'menu', 'wamid.down')
    expect((await marks()).at(-1)![2]).toContain('HTTP 500')
    expect(sent).toHaveLength(1)
  })
})

describe('calling the team, and no AI (SPEC 7.5 and 7.6)', () => {
  const HUMAN = 'Baik, tim kami akan membalas di sini.'
  const FALLBACK = 'Maaf, kami belum bisa menjawab pesan ini secara otomatis. Tim kami akan membalas secepatnya.'
  const withoutKey = () => settings('agent', { 'sapabot.aiApiKey': null })
  /** Writes on Telegram, and gives what the customer got at once. */
  const tell = async (user: string, text: string) => {
    const before = sent.length
    expect((await say(user, text)).status).toBe(200)
    return got(user, before)
  }
  const got = (user: string, from = 0) => sent.slice(from).filter(m => m.chat_id === user).map(m => m.text)
  const tickets = () => inDatabase(({ sql }) => [...sql.exec('SELECT summary, status FROM sb_tickets ORDER BY rowid').raw()])
  const alerts = () => sent.filter(m => m.chat_id === '999').map(m => m.text.split('\n')[0])
  const minutesPaused = async (user: string) => Math.round((((await conversation(user)).paused_until ?? 0) - Date.now()) / 60_000)
  beforeEach(() => settings('sapabot-channels', { 'sapabot.ownerTelegramChatId': '999' }))

  it('sends the text, opens one ticket, pauses for an hour, and alerts the owner (TC-15)', async () => {
    await shop()
    await settings('mail', { 'mail.enabled': true, 'mail.host': '127.0.0.1', 'mail.port': 1, 'mail.fromAddress': 'bot@contoh.id', 'mail.password': 'test' })
    await settings('sapabot-channels', { 'sapabot.ownerEmail': 'pemilik@contoh.id' })
    await say('human', 'ada diskon?')
    await tell('human', 'menu')
    expect(await tell('human', '4')).toEqual([HUMAN])
    expect(await tickets()).toEqual([['[Pilihan "Hubungi tim"] 4', 'open']])
    expect(await minutesPaused('human')).toBe(60)
    expect(alerts()).toEqual(['[SapaBot] Tiket Eskalasi (other): Pilihan "Hubungi tim"'])
    expect(await inDatabase(({ sql }) => [...sql.exec('SELECT to_address, subject FROM mail_outbox').raw()]))
      .toEqual([['pemilik@contoh.id', '[SapaBot] Tiket Eskalasi (other): Pilihan "Hubungi tim"']])
    // The team has the conversation, also for what waited for the AI.
    await answer('human')
    expect(aiRequests).toEqual([])
    expect(await tell('human', 'menu')).toEqual([])

    // After the hour the bot is back, and the ticket is still the same one.
    await database(env).sapabotSetConvPaused((await conversation('human')).id, null)
    await later('human', 31_000)
    refusedChat = '999'
    await tell('human', 'menu')
    expect(await tell('human', '4')).toEqual([HUMAN])
    expect(await tickets()).toHaveLength(1)
    expect(await minutesPaused('human')).toBe(60)
  })

  it('calls the team on the retry when the agent stopped after storing it (TC-17)', async () => {
    await shop()
    await tell('human-retry', 'menu')
    await runInDurableObject(agentOf('human-retry'), (_, { storage }) => {
      vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('restarted'))
    })
    expect((await say('human-retry', '4', 7001)).status).toBe(500)
    expect(alerts()).toEqual([])
    await say('human-retry', '4', 7001)
    await say('human-retry', '4', 7001)
    expect(got('human-retry')).toEqual([MAIN, HUMAN])
    expect(alerts()).toHaveLength(1)
    expect(await tickets()).toHaveLength(1)
  })

  it('hands over to the AI for the next text, and "menu" still works (TC-16)', async () => {
    await shop()
    await tell('to-ai', 'menu')
    expect(await tell('to-ai', '3')).toEqual(['Silakan tulis pertanyaan Anda.'])
    expect(await tell('to-ai', 'jam buka hari raya?')).toEqual([])
    await answer('to-ai')
    expect(got('to-ai').at(-1)).toBe('Baik, Kak.')
    expect(await tell('to-ai', 'menu')).toEqual([MAIN])
  })

  it('serves customers without an AI key: menus, one fallback in 10 minutes, one ticket (TC-22)', async () => {
    await withoutKey()
    await shop()
    expect(await tell('no-ai', 'Halo')).toEqual([MAIN])
    expect(await tell('no-ai', '2')).toEqual([HOURS])
    for (const text of ['ada diskon?', 'untuk 10 bungkus']) expect(await tell('no-ai', text)).toEqual([])
    const before = sent.length
    await answer('no-ai')
    // The menu that is open, after the text for this.
    expect(got('no-ai', before)).toEqual([FALLBACK, MAIN])
    expect(await tickets()).toEqual([['[Pesan belum terjawab] ada diskon?\nuntuk 10 bungkus', 'open']])
    expect(alerts()).toHaveLength(1)
    expect(await minutesPaused('no-ai')).toBeLessThanOrEqual(0)
    expect((await marks()).slice(-2).map(row => row[1])).toEqual(['fallback', expect.stringMatching(/^menu:/)])
    expect(await tell('no-ai', '2')).toEqual([HOURS])

    await tell('no-ai', 'bagaimana?')
    await answer('no-ai')
    expect(got('no-ai', before)).toEqual([FALLBACK, MAIN, HOURS])
    await inDatabase(({ sql }) => sql.exec('UPDATE sb_messages SET created_at = created_at - 660000'))
    await tell('no-ai', 'halo?')
    await answer('no-ai')
    expect(got('no-ai', before).slice(3)).toEqual([FALLBACK, MAIN])
    // The team still has the first ticket.
    expect(await tickets()).toHaveLength(1)
    expect(alerts()).toHaveLength(1)
    expect(aiRequests).toEqual([])
  })

  it('answers a question in a first message without AI too, and shows the submenu that is open', async () => {
    await withoutKey()
    await shop()
    expect(await tell('no-ai-first', 'Halo, ada diskon?')).toEqual([MAIN])
    await answer('no-ai-first')
    expect(await thread('no-ai-first')).toEqual(['user: Halo, ada diskon?', ...[MAIN, FALLBACK, MAIN].map(text => `assistant: ${text}`)])

    await conversation('no-ai-deep')
    for (const text of ['menu', '1', 'ada diskon?']) await tell('no-ai-deep', text)
    await answer('no-ai-deep')
    expect(got('no-ai-deep')).toEqual([MAIN, PRODUCTS, FALLBACK, PRODUCTS])
  })

  it('drops a waiting text without AI when a fixed reply answers the customer (SPEC 7.3)', async () => {
    await withoutKey()
    await shop()
    await conversation('no-ai-drop')
    await tell('no-ai-drop', 'ada diskon?')
    await tell('no-ai-drop', 'jam buka')
    await answer('no-ai-drop')
    expect(got('no-ai-drop')).toEqual(['Buka 08.00.'])
  })

  it('stays silent in a pause that began while the message waited, also without AI', async () => {
    await withoutKey()
    await tell('no-ai-pause', 'ada diskon?')
    await database(env).sapabotSetConvPaused((await conversation('no-ai-pause')).id, Date.now() + 60_000)
    await answer('no-ai-pause')
    expect(sent).toEqual([])
    expect(await tickets()).toEqual([])
  })

  it('calls the team without AI for an escalation keyword and for "Tanya AI" (TC-23)', async () => {
    await withoutKey()
    await shop()
    expect(await tell('no-ai-word', 'mau refund, jam buka?')).toEqual([HUMAN])
    await tell('no-ai-ask', 'menu')
    expect(await tell('no-ai-ask', '3')).toEqual([HUMAN])
    expect(await tickets()).toEqual([['[Kata kunci eskalasi] mau refund, jam buka?', 'open'], ['[Pilihan "Tanya AI"] 3', 'open']])
    expect([await minutesPaused('no-ai-word'), await minutesPaused('no-ai-ask')]).toEqual([60, 60])
  })

  it('stops the AI at the budget only when the owner chose so (TC-23)', async () => {
    await settings('agent', { 'sapabot.aiMonthlyBudgetUsd': 1 })
    await database(env).sapabotRecordAiUsage('answer', [{ model: 'gpt-4o', usage: { input: 400_000, cached: 0, output: 0 } }])
    await tell('budget', 'ada diskon?')
    await answer('budget')
    expect(got('budget')).toEqual(['Baik, Kak.'])

    await settings('agent', { 'sapabot.aiOverBudget': 'stop' })
    await tell('budget', 'ada promo?')
    await answer('budget')
    expect(got('budget')).toEqual(['Baik, Kak.', FALLBACK])
    expect(await tell('budget', 'mau refund')).toEqual([HUMAN])
    expect(aiRequests).toHaveLength(1)
    const suggest = await call('/api/sapabot/playground', { method: 'POST', cookie, body: { messages: [{ role: 'user', content: 'Halo' }] } })
    expect(await suggest.json()).toEqual({ error: 'Batas biaya AI bulan ini sudah tercapai, jadi AI dihentikan. Pemilik bisa menaikkan batasnya di Biaya AI.' })
  })

  it('sends the menu after the apology when the AI fails, and opens one ticket without repeating alerts', async () => {
    await shop()
    await conversation('ai-down')
    ai = () => { throw new Error('out of credit') }
    await tell('ai-down', 'ada diskon?')
    await answer('ai-down')
    expect(got('ai-down')).toEqual([expect.stringContaining('gangguan sementara'), MAIN])
    expect(await tickets()).toEqual([['[Gangguan AI] ada diskon?', 'open']])
    expect(alerts()).toHaveLength(1)
    await tell('ai-down', 'masih belum bisa?')
    await answer('ai-down')
    expect(await tickets()).toHaveLength(1)
    expect(alerts()).toHaveLength(1)
    await later('ai-down', 6_000)
    expect(await tell('ai-down', '2')).toEqual([HOURS])
  }, 20_000)

  it('treats empty AI text and exhausted tool rounds as failures, while still counting tokens and cost', async () => {
    await shop()
    for (const [user, responder, expectedCalls] of [
      ['ai-empty', () => '', 1],
      ['ai-rounds', () => ({ tool: 'catalogQuery', args: { query: 'kopi' } }), 6],
    ] as const) {
      await conversation(user)
      ai = responder
      await tell(user, 'ada diskon?')
      await answer(user)
      expect(got(user)).toEqual([expect.stringContaining('gangguan sementara'), MAIN])
      const rows = await inDatabase(({ sql }) =>
        sql.exec<{ input_tokens: number; output_tokens: number; cost_usd: number; content: string }>(
          `SELECT input_tokens, output_tokens, cost_usd, content FROM sb_messages
           WHERE conversation_id = (SELECT id FROM sb_conversations WHERE channel_user_id = ?)
             AND role = 'assistant' AND model_used IS NOT NULL`,
          user,
        ).toArray(),
      )
      expect(rows).toHaveLength(1)
      expect(rows[0]!.input_tokens).toBe(100 * expectedCalls)
      expect(rows[0]!.output_tokens).toBe(10 * expectedCalls)
      expect(rows[0]!.cost_usd).toBeGreaterThan(0)
    }
    expect(await tickets()).toEqual([
      ['[Gangguan AI] ada diskon?', 'open'],
      ['[Gangguan AI] ada diskon?', 'open'],
    ])
    // Both conversations get a ticket, while the global 30-minute outage throttle sends one alert.
    expect(alerts()).toHaveLength(1)
    expect(sent.filter(m => m.chat_id === '999')[0]!.text).toContain('Tiket Eskalasi')
  })

  it('throttles outage alerts to once per 30 minutes per kind, keeps every ticket, and never throttles other tickets', async () => {
    await shop()
    const fullAlerts = () => sent.filter(m => m.chat_id === '999').map(m => m.text)

    // Two AI failures within 30 minutes -> 2 tickets, 1 alert mentioning Tiket Eskalasi.
    ai = () => { throw new Error('out of credit') }
    for (const user of ['ai-1', 'ai-2']) {
      await conversation(user)
      await tell(user, 'ada diskon?')
      await answer(user)
    }
    expect(await tickets()).toHaveLength(2)
    expect(fullAlerts()).toHaveLength(1)
    expect(fullAlerts()[0]).toContain('Percakapan lain mungkin ikut terdampak')
    expect(fullAlerts()[0]).toContain('Tiket Eskalasi')

    // Failed send within the same 30 minutes is counted separately -> 3 tickets, 2 alerts.
    ai = () => 'Baik, Kak.'
    refusedChat = 'send-1'
    await tell('send-1', 'halo')
    await answer('send-1')
    expect(await tickets()).toHaveLength(3)
    expect(fullAlerts()).toHaveLength(2)
    expect(fullAlerts()[1]).toContain('Gagal terkirim')
    expect(fullAlerts()[1]).toContain('Percakapan lain mungkin ikut terdampak')

    // A second failed send on another conversation within 30 minutes -> 4 tickets, still 2 alerts.
    refusedChat = 'send-2'
    await tell('send-2', 'halo lagi')
    await answer('send-2')
    expect(await tickets()).toHaveLength(4)
    expect(fullAlerts()).toHaveLength(2)

    // Non-outage tickets ("Hubungi tim" and no-AI fallback) are never throttled -> each sends its own alert.
    await tell('human-1', 'menu')
    await tell('human-1', '4')
    await tell('human-2', 'menu')
    await tell('human-2', '4')
    expect(await tickets()).toHaveLength(6)
    expect(fullAlerts()).toHaveLength(4)

    // After 30 minutes, both outage kinds alert once again.
    await inDatabase(({ sql }) => sql.exec("UPDATE sb_rate SET reset_at = 0 WHERE key LIKE 'outage-alert:%'"))
    ai = () => { throw new Error('still down') }
    await conversation('ai-3')
    await tell('ai-3', 'halo?')
    await answer('ai-3')
    refusedChat = 'send-3'
    ai = () => 'Baik, Kak.'
    await tell('send-3', 'halo?')
    await answer('send-3')
    expect(await tickets()).toHaveLength(8)
    expect(fullAlerts()).toHaveLength(6)
  }, 25_000)

  it('opens one ticket and alerts once when a reply is refused at once by the channel', async () => {
    await shop()
    await conversation('refused-ai')
    refusedChat = 'refused-ai'
    await tell('refused-ai', 'ada diskon?')
    await answer('refused-ai')
    expect(await tickets()).toEqual([[expect.stringContaining('[Gagal terkirim]'), 'open']])
    expect(alerts()).toHaveLength(1)
    // A second refused reply on the same conversation keeps the single ticket and does not alert again.
    await tell('refused-ai', 'Halo lagi?')
    await answer('refused-ai')
    expect(await tickets()).toHaveLength(1)
    expect(alerts()).toHaveLength(1)
  })

  it('opens one ticket and alerts once when a fixed reply is refused at once by the channel', async () => {
    await shop()
    await entry({ name: 'Promo', keywords: ['promo'], body: 'Diskon 10%' })
    refusedChat = 'refused-fixed'
    await tell('refused-fixed', 'promo')
    expect(await tickets()).toEqual([[expect.stringContaining('[Gagal terkirim]'), 'open']])
    expect(alerts()).toHaveLength(1)
  })

  it('counts a bot with auto replies and no AI as ready, and keeps the settings from members (TC-22, TC-27)', async () => {
    await withoutKey()
    await shop()
    expect(await (await call('/api/sapabot/status', { cookie })).json()).toMatchObject({ aiConfigured: false, autoReplies: 4, connectedChannels: 3 })
    const member = await accountSession(cookie, 'staf-cs')
    const change = (changes: unknown) => call('/api/admin/sapabot/agent/settings', { method: 'PUT', cookie: member, body: { changes } })
    expect((await change({ 'sapabot.fallbackMessage': 'x' })).status).toBe(403)
    expect((await change({ 'sapabot.aiOverBudget': 'stop' })).status).toBe(403)
  })
})

describe('what staff, the AI, and the automation see of fixed replies (SPEC 7.9)', () => {
  const NOTE = 'Sebagian balasan dalam riwayat ini dikirim otomatis'
  const inbox = async (user: string) => {
    const { id } = await conversation(user)
    const { messages } = await (await call(`/api/sapabot/inbox/${id}`, { cookie })).json<{ messages: ThreadMessage[] }>()
    return messages.map(m => [m.role, m.auto_name, m.send_error])
  }

  it('names the reply, menu, or choice behind each message, with the reason of a refused send (TC-29)', async () => {
    await shop()
    const price = await entry()
    for (const text of ['menu', '1', '0', '4']) await say('named', text)
    expect(await inbox('named')).toEqual([
      ['user', 'Menu utama toko', null], ['assistant', 'Menu utama toko', null],
      ['user', 'Produk', null], ['assistant', 'Produk', null],
      ['user', 'Kembali', null], ['assistant', 'Menu utama toko', null],
      ['user', 'Hubungi tim', null], ['assistant', 'Hubungi tim', null],
    ])

    refusedChat = 'named-refused'
    await conversation('named-refused')
    await say('named-refused', 'harga')
    await say('named-refused', 'ada diskon?')
    expect(await inbox('named-refused')).toEqual([['user', 'Harga', null], ['assistant', 'Harga', expect.stringContaining('chat not found')], ['user', null, null]])
    await inDatabase(({ sql }) => sql.exec('DELETE FROM sb_auto_replies WHERE id = ?', price.id))
    expect((await inbox('named-refused'))[1]![1]).toBeNull()
  })

  it('gives the AI the fixed replies as history, and says that they are not its own (TC-29)', async () => {
    await shop()
    await conversation('ai-history')
    for (const text of ['ada promo?', 'sampai kapan?']) { await say('ai-history', text); await answer('ai-history') }
    expect(JSON.stringify(aiRequests)).not.toContain(NOTE)
    await say('ai-history', 'jam buka')
    await say('ai-history', 'hari Minggu juga?')
    await answer('ai-history')
    expect(aiRequests[2]!.messages.filter(m => m.role !== 'system').map(m => m.content)).toEqual(['ada promo?', 'Baik, Kak.', 'sampai kapan?', 'Baik, Kak.', 'jam buka', HOURS.split('\n')[0], 'hari Minggu juga?'])
    expect(JSON.stringify(aiRequests[2])).toContain(NOTE)

    const { id } = await conversation('ai-history')
    expect((await call(`/api/sapabot/inbox/${id}/suggest`, { method: 'POST', cookie, body: {} })).status).toBe(200)
    expect(JSON.stringify(aiRequests[3])).toContain(NOTE)
  })

  it('costs nothing, and starts no analysis and no follow-up by itself (TC-30)', async () => {
    await shop()
    const db = database(env)
    const inHours = Date.now() + 4 * 60 * 60 * 1000
    const costs = async () => (await call('/api/admin/sapabot/costs', { cookie })).json()
    const before = await costs()
    for (const text of ['menu', '1', '1', '0', '0', 'menu', '2', '0']) { await say('only-menu', text); await later('only-menu', 6_000) }
    expect(await db.sapabotPickPendingInsights(inHours)).toEqual([])
    expect(await db.sapabotCountPendingInsights(inHours)).toBe(0)
    expect(await db.sapabotPickFollowups(inHours)).toEqual([])
    expect(await costs()).toEqual(before)

    // Questions count as before, also those that a keyword answered.
    await entry()
    for (const text of ['harga?', 'Yang susu?', 'Yang hitam?', 'Bisa antar?']) { await later('only-menu', 61_000); await say('only-menu', text); await answer('only-menu') }
    expect((await db.sapabotPickFollowups(inHours)).map(c => c.reason)).toEqual(['active'])
    expect(await db.sapabotCountPendingInsights(inHours)).toBe(1)
  })
})

describe('the preview (SPEC 7.8)', () => {
  const ask = (body: unknown, as = cookie) => call('/api/sapabot/auto-replies/preview', { method: 'POST', cookie: as, body })
  const all = () => inDatabase(({ sql }) => ['sb_conversations', 'sb_messages', 'sb_tickets', 'sb_auto_replies', 'sb_auto_options'].map(table =>
    sql.exec(`SELECT * FROM ${table} ORDER BY rowid`).toArray()))

  it.each([
    ['with', ['Halo, ada diskon?', '1', '1', '0', 'kapan kirim?', '2', 'Jam buka?', 'menu', '3', 'jam buka hari Senin?', 'menu', '4', 'menu']],
    ['without', ['Halo, ada diskon?', '2', '0', '1', 'saya mau refund', 'menu']],
  ])('gives what a real message gives, and changes nothing, %s AI (TC-28)', async (ai, says) => {
    await shop()
    if (ai === 'without') await settings('agent', { 'sapabot.aiApiKey': null })
    let state: PreviewState | null = null
    const previewed: string[][] = []
    const before = await all()
    for (const text of says) {
      const response = await ask({ channel: 'gowa', text, includeOff: false, state })
      expect(response.status).toBe(200)
      const result: PreviewResult = await response.json<PreviewResult>()
      state = result.state
      previewed.push([...result.sends.map(numberedText), ...(result.next === 'ai' ? ['Baik, Kak.'] : [])])
    }
    expect(state!.paused).toBe(true)
    expect(await all()).toEqual(before)
    expect([sent, aiRequests]).toEqual([[], []])

    const real: string[][] = []
    for (const text of says) {
      const from = sent.length
      await deliverOn.gowa('previewed', text, updateId++)
      await answer('previewed', 'gowa')
      real.push(sent.slice(from).map(m => m.text))
      await later('previewed', 31_000, 'gowa')
    }
    expect(previewed).toEqual(real)
    expect(previewed.flat().length).toBeGreaterThan(5)
  })

  it('takes a press, says what happens besides, and shows entries that are off only when asked', async () => {
    const { main, products } = await shop()
    const send = async (over: Record<string, unknown>) => (await ask({ channel: 'telegram', text: 'menu', includeOff: false, state: null, ...over })).json<PreviewResult>()
    const { sends: [menu] } = await send({})
    expect(menu!.rows.map(row => row.label)).toEqual(['Produk', 'Jam buka', 'Tanya AI', 'Hubungi tim'])
    expect((await send({ text: 'Produk', press: menu!.rows[0]!.ref })).sends).toEqual([expect.objectContaining({ ref: `menu:${products.id}` })])
    const human = await send({ text: 'Hubungi tim', press: menu!.rows[3]!.ref })
    expect(human).toMatchObject({ next: 'human', state: { paused: true, menu: null } })
    expect(await send({ state: human.state })).toMatchObject({ sends: [], next: 'paused' })
    expect((await send({ text: 'ada diskon?', state: { ...human.state, paused: false } })).next).toBe('ai')

    await call(`/api/sapabot/auto-replies/${main.id}`, { method: 'PATCH', cookie, body: { enabled: false } })
    expect(await send({})).toMatchObject({ sends: [], next: 'ai' })
    expect((await send({ includeOff: true })).sends[0]!.ref).toBe(`menu:${main.id}`)
  })

  it('refuses a request that is not one of the page', async () => {
    const good = { channel: 'gowa', text: 'halo', includeOff: false, state: { menu: { path: [1], optionIds: [2], replied: false, expiresAt: 1 }, aiUntil: 0, paused: false } }
    const { state } = good
    expect((await ask(good, await accountSession(cookie, 'staf-cs'))).status).toBe(200)
    expect((await call('/api/sapabot/auto-replies/preview', { method: 'POST', body: good })).status).toBe(401)
    for (const bad of [
      null, { ...good, channel: 'sms' }, { ...good, text: ' ' }, { ...good, text: 'x'.repeat(4097) }, { ...good, press: 1 }, { ...good, includeOff: 1 },
      { ...good, state: undefined }, { ...good, state: { ...state, paused: 1 } }, { ...good, state: { ...state, aiUntil: null } },
      { ...good, state: { ...state, menu: { ...state.menu, path: ['1'] } } }, { ...good, state: { ...state, menu: { ...state.menu, optionIds: Array(101).fill(1) } } },
      { ...good, state: { ...state, menu: { ...state.menu, expiresAt: 'x' } } }, { ...good, state: { ...state, menu: undefined } },
    ]) expect((await ask(bad)).status).toBe(400)
  })
})

describe('WhatsApp customers with a hidden number (SPEC section 5)', () => {
  /** A message as Meta sends it: the number only when it may be shown, the user id always. */
  const write = async (from: { phone?: string; id: string; name?: string; username?: string }, text: string) => {
    const { phone, id, name, username } = from
    expect((await deliverWhatsApp({
      contacts: [{ wa_id: phone, user_id: id, profile: { name, username } }],
      messages: [{ from: phone, from_user_id: id, id: `wamid.${updateId++}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
    })).status).toBe(200)
  }
  const changeNumber = async (system: Record<string, unknown>, from?: string) =>
    expect((await deliverWhatsApp({ messages: [{ from, id: `wamid.${updateId++}`, timestamp: '1', type: 'system', system: { body: 'User changed', ...system } }] })).status).toBe(200)
  const conversations = () => inDatabase(({ sql }) =>
    [...sql.exec('SELECT channel_user_id, wa_user_id, display_name FROM sb_conversations ORDER BY rowid').raw()])
  const texts = () => inDatabase(({ sql }) => [...sql.exec("SELECT content FROM sb_messages WHERE role = 'user' ORDER BY rowid").raw()].flat())
  const keyword = (word: string, body: string) =>
    call('/api/sapabot/auto-replies', { method: 'POST', cookie, body: { kind: 'reply', name: word, body, keywords: [word] } })

  it('stores and answers a message without a number: fixed replies, the AI, and the team (TC-35)', async () => {
    await keyword('harga', 'Mulai Rp15.000.')
    const hidden = { id: 'ID.35A', username: 'siti.kopi' }
    await write(hidden, 'harga')
    await write(hidden, 'Ada stok kopi?')
    await answer('ID.35A', 'whatsapp')
    const { id } = await conversation('ID.35A', 'whatsapp')
    expect((await call(`/api/sapabot/inbox/${id}/reply`, { method: 'POST', cookie, body: { text: 'Dari tim' } })).status).toBe(200)
    expect(sent).toEqual(['Mulai Rp15.000.', 'Baik, Kak.', 'Dari tim'].map(text => ({ chat_id: 'recipient ID.35A', text })))
    expect(await texts()).toEqual(['harga', 'Ada stok kopi?'])

    sent = []
    await write({ phone: '62835', id: 'ID.35B' }, 'harga')
    expect(sent).toEqual([{ chat_id: '62835', text: 'Mulai Rp15.000.' }])
  })

  it('keeps one conversation when the number is hidden and shown again (TC-36)', async () => {
    await keyword('harga', 'Mulai Rp15.000.')
    // From before the update: the user id is not known yet.
    await sayWhatsApp('62836', 'Halo', 'wamid.before')
    const customer = { id: 'ID.36A', name: 'Siti' }
    await write({ ...customer, phone: '62836' }, 'satu')
    await write(customer, 'harga')
    await write({ ...customer, phone: '62836' }, 'tiga')
    expect(await conversations()).toEqual([['62836', 'ID.36A', 'Siti']])
    expect(await texts()).toEqual(['Halo', 'satu', 'harga', 'tiga'])
    // The number is known, so it is used.
    expect(sent).toEqual([{ chat_id: '62836', text: 'Mulai Rp15.000.' }])
    // One agent for both: one answer to all that waited.
    expect(await answer('ID.36A', 'whatsapp')).toBe(false)
    expect(await answer('62836', 'whatsapp')).toBe(true)
    expect(customerTexts(aiRequests[0])!.at(-1)).toBe('Halo\nsatu\ntiga')
  })

  it('keeps the conversation of a customer whose number appears later (TC-36)', async () => {
    await write({ id: 'ID.36B' }, 'satu')
    await write({ phone: '628360', id: 'ID.36B' }, 'dua')
    expect(await conversations()).toEqual([['ID.36B', 'ID.36B', null]])
    expect(await texts()).toEqual(['satu', 'dua'])
  })

  it('follows a changed number, shown or hidden, without storing or sending anything (TC-37)', async () => {
    await write({ phone: '62837', id: 'ID.37A', name: 'Siti' }, 'satu')
    await write({ id: 'ID.37H' }, 'halo')
    const shown = { type: 'user_changed_number', wa_id: '628370', user_id: 'ID.37B', previous_user_id: 'ID.37A' }
    // Delivered twice, as Meta may do.
    for (let i = 0; i < 2; i++) await changeNumber(shown, '62837')
    expect((await conversations())[0]).toEqual(['628370', 'ID.37B', 'Siti'])
    await changeNumber({ type: 'user_changed_user_id', user_id: 'ID.37C', previous_user_id: 'ID.37B' })
    await changeNumber({ type: 'user_changed_user_id', user_id: 'ID.37I', previous_user_id: 'ID.37H' })
    // Nobody we know.
    await changeNumber({ type: 'user_changed_user_id', user_id: 'ID.37Z', previous_user_id: 'ID.37Y' })
    expect(await conversations()).toEqual([['ID.37C', 'ID.37C', 'Siti'], ['ID.37I', 'ID.37I', null]])
    expect(await texts()).toEqual(['satu', 'halo'])
    expect(sent).toEqual([])

    await write({ id: 'ID.37C', name: 'Siti' }, 'dua')
    expect(await conversations()).toHaveLength(2)
    expect((await thread('ID.37C', 'whatsapp'))).toEqual(['user: satu', 'user: dua'])
  })

  it('finds a changed number by the old one, and leaves other customers alone (TC-37)', async () => {
    // From before the update, so only the number is known.
    await sayWhatsApp('62838', 'Halo', 'wamid.old')
    await changeNumber({ type: 'user_changed_number', wa_id: '628380', user_id: 'ID.38B', previous_user_id: 'ID.38A' }, '62838')
    expect(await conversations()).toEqual([['628380', 'ID.38B', null]])

    // Someone else has the old number now, and Meta delivers the change once more.
    await write({ phone: '62838', id: 'ID.38N' }, 'Saya orang baru')
    await changeNumber({ type: 'user_changed_number', wa_id: '628381', user_id: 'ID.38C', previous_user_id: 'ID.38A' }, '62838')
    // This one wrote from the new number before the change arrived: two conversations, both kept.
    await write({ phone: '628382', id: 'ID.38M' }, 'Nomor baru saya')
    await changeNumber({ type: 'user_changed_number', wa_id: '628382', user_id: 'ID.38M', previous_user_id: 'ID.38N' }, '62838')
    expect(await conversations()).toEqual([['628380', 'ID.38B', null], ['62838', 'ID.38N', null], ['628382', 'ID.38M', null]])
  })

  it('shows the name or the username, and no user id as a contact (TC-38)', async () => {
    await write({ id: 'ID.38A', name: 'Siti', username: 'siti.kopi' }, 'Halo')
    await write({ id: 'ID.38B', username: 'budi' }, 'Halo')
    expect((await conversations()).map(row => row[2])).toEqual(['Siti', '@budi'])
    expect(['ID.38A', 'US.13491208655302741918', '6281234', '6281234@s.whatsapp.net', '123@lid'].map(customerNumber))
      .toEqual(['Nomor disembunyikan', 'Nomor disembunyikan', '6281234', '6281234@s.whatsapp.net', '123@lid'])

    const db = database(env)
    await db.sapabotCreateLead({ name: 'Siti', channelUserId: 'ID.38A', intent: 'Beli kopi' })
    await db.sapabotCreateLead({ name: 'Rani', channelUserId: '6281234', intent: 'Beli teh' })
    const csv = await (await call('/api/sapabot/leads/export', { cookie })).text()
    expect(csv).toContain(',Siti,,Beli kopi')
    expect(csv).toContain(',Rani,6281234,Beli teh')
    expect(csv).not.toContain('ID.38A')
  })
})

describe('what the bot cannot read: stickers, photos, files', () => {
  const NOTICE = (what: string) => `Maaf, asisten otomatis kami belum bisa membaca ${what}. Silakan tulis pesan Anda dalam bentuk teks.`
  const sendTelegram = (user: string, content: Record<string, unknown>, id = updateId++) =>
    call('/api/webhooks/telegram', {
      method: 'POST', headers: { 'x-telegram-bot-api-secret-token': TELEGRAM_SECRET },
      body: { update_id: id, message: { chat: { id: user, type: 'private' }, from: { first_name: 'Rani' }, ...content } },
    })

  it.each([
    ['stiker', { sticker: { emoji: '👍' } }, '(pelanggan mengirim stiker: 👍)'],
    ['video', { video: {} }, '(pelanggan mengirim video)'],
    ['pesan video', { video_note: {} }, '(pelanggan mengirim pesan video)'],
    ['GIF', { animation: {}, document: { file_name: 'a.mp4' } }, '(pelanggan mengirim GIF)'],
    ['dokumen', { document: { file_name: 'bukti.pdf' } }, '(pelanggan mengirim dokumen: bukti.pdf)'],
    ['lokasi', { location: { latitude: -6.2, longitude: 106.8 } }, '(pelanggan mengirim lokasi: -6.2, 106.8)'],
    ['kontak', { contact: { first_name: 'Budi', phone_number: '62811' } }, '(pelanggan mengirim kontak: Budi 62811)'],
    ['foto', { photo: [{ file_id: 'kecil' }, { file_id: 'besar' }] }, '(pelanggan mengirim foto)'],
    // Nothing transcribes it: the tests have no Workers AI.
    ['pesan suara', { voice: { file_id: 'v1' } }, '(pelanggan mengirim pesan suara)'],
    ['pesan jenis ini', { dice: {} }, '(pelanggan mengirim pesan jenis lain)'],
  ])('keeps a line for a Telegram %s, answers it without AI, and matches no keyword with it', async (what, content, line) => {
    await entry({ name: 'Kirim', keywords: ['mengirim', 'pelanggan', 'stiker', 'foto'] })
    const user = `att-${what}`
    await say(user, 'Halo')
    await answer(user)
    const asked = aiRequests.length
    expect((await sendTelegram(user, content)).status).toBe(200)
    expect(sent.at(-1)!.text).toBe(NOTICE(what))
    expect(await answer(user)).toBe(false)
    expect(aiRequests).toHaveLength(asked)
    expect((await thread(user)).slice(2)).toEqual([`user: ${line}`, `assistant: ${NOTICE(what)}`])
    expect((await marks()).slice(-2)).toEqual([['user', 'unreadable', null], ['assistant', 'unreadable', null]])
  })

  it('says so once in 10 minutes, keeps every message, and moves the conversation to the top', async () => {
    await say('album', 'Halo')
    await answer('album')
    await inDatabase(({ sql }) => sql.exec('UPDATE sb_conversations SET last_message_at = 1'))
    for (let i = 0; i < 3; i++) await sendTelegram('album', { photo: [{ file_id: `f${i}` }] })
    expect(sent.map(m => m.text)).toEqual(['Baik, Kak.', NOTICE('foto')])
    expect(await thread('album')).toHaveLength(6)
    expect((await conversation('album')).last_message_at).toBeGreaterThan(Date.now() - 60_000)
    expect((await conversation('album')).paused_until).toBeNull()
    await inDatabase(({ sql }) => sql.exec('UPDATE sb_messages SET created_at = created_at - 660000'))
    await sendTelegram('album', { sticker: {} })
    expect(sent.at(-1)!.text).toBe(NOTICE('stiker'))
  })

  it('gives a retry the same answer when the agent stopped after storing it', async () => {
    await conversation('att-retry')
    await runInDurableObject(agentOf('att-retry'), (_, { storage }) => { vi.spyOn(storage, 'put').mockRejectedValueOnce(new Error('restarted')) })
    expect((await sendTelegram('att-retry', { sticker: {} }, 8101)).status).toBe(500)
    await sendTelegram('att-retry', { sticker: {} }, 8101)
    await sendTelegram('att-retry', { sticker: {} }, 8101)
    expect(sent.map(m => m.text)).toEqual([NOTICE('stiker')])
    expect(await thread('att-retry')).toHaveLength(2)
  })

  it('welcomes a new customer who starts with a sticker', async () => {
    await entry({ name: 'Sapaan', body: 'Selamat datang!', keywords: [], isWelcome: true })
    await sendTelegram('att-new', { sticker: {} })
    expect(sent.map(m => m.text)).toEqual(['Selamat datang!'])
  })

  it('stays silent in a pause, and leaves a question that waits without AI to its own answer', async () => {
    const { id } = await conversation('att-pause')
    await database(env).sapabotSetConvPaused(id, Date.now() + 60_000)
    await sendTelegram('att-pause', { sticker: {} })
    expect(sent).toEqual([])
    expect(await thread('att-pause')).toEqual(['user: (pelanggan mengirim stiker)'])

    await settings('agent', { 'sapabot.aiApiKey': null })
    await conversation('att-wait')
    await say('att-wait', 'ada diskon?')
    await sendTelegram('att-wait', { sticker: {} })
    await answer('att-wait')
    expect(sent.map(m => m.text)).toEqual([NOTICE('stiker'), expect.stringContaining('belum bisa menjawab')])
  })

  it('gives a caption to the AI, with word that it cannot see the rest', async () => {
    await conversation('att-caption')
    await sendTelegram('att-caption', { video: {}, caption: 'ini rusak kenapa?' })
    await answer('att-caption')
    expect(await thread('att-caption')).toEqual(['user: (pelanggan mengirim video)\nini rusak kenapa?', 'assistant: Baik, Kak.'])
    expect(aiRequests[0]!.messages.filter(m => m.role === 'system').map(m => m.content).join()).toContain('tidak bisa kamu lihat')
  })

  it('keeps the line on WhatsApp Cloud API and GOWA, and stores nothing for a reaction', async () => {
    const wa = (over: Record<string, unknown>, id: string) =>
      deliverWhatsApp({ messages: [{ from: '62899', id, timestamp: String(Math.floor(Date.now() / 1000)), ...over }] })
    await wa({ type: 'sticker', sticker: { id: 's' } }, 'wa1')
    await wa({ type: 'document', document: { filename: 'nota.pdf', caption: 'ini notanya' } }, 'wa2')
    await wa({ type: 'image', image: { id: 'i' } }, 'wa3')
    await wa({ type: 'reaction', reaction: { emoji: '👍' } }, 'wa4')
    expect(await thread('62899', 'whatsapp')).toEqual([
      'user: (pelanggan mengirim stiker)', `assistant: ${NOTICE('stiker')}`,
      'user: (pelanggan mengirim dokumen: nota.pdf)\nini notanya', 'user: (pelanggan mengirim foto)',
    ])
    await gowa({ chat_id: '628@s.whatsapp.net', sticker: 'statics/media/a.webp' }, 'g1')
    await gowa({ chat_id: '628@s.whatsapp.net', image: { url: 'https://gowa.example.com/a.jpg', caption: 'ini' } }, 'g2')
    expect((await thread('628@s.whatsapp.net', 'gowa')).filter(m => m.startsWith('user'))).toEqual([
      'user: (pelanggan mengirim stiker)', 'user: (pelanggan mengirim foto)\nini',
    ])
  })

  it('shows a photo stored up to v0.1.2 without its dead address', async () => {
    const { id } = await conversation('att-old')
    await inDatabase(({ sql }) => sql.exec("INSERT INTO sb_messages (id, conversation_id, role, content, created_at) VALUES ('old', ?, 'user', ?, ?)",
      id, '(pelanggan mengirim gambar)\n[IMAGE_URL: https://api.telegram.org/file/bot***/photos/a.jpg]', Date.now()))
    const { messages } = await (await call(`/api/sapabot/inbox/${id}`, { cookie })).json<{ messages: ThreadMessage[] }>()
    expect(messages.map(m => [m.content, m.has_photo])).toEqual([['(pelanggan mengirim gambar)', false]])
    const { items } = await (await call('/api/sapabot/inbox', { cookie })).json<{ items: { last_message: string }[] }>()
    expect(items[0]!.last_message).toBe('(pelanggan mengirim gambar)')
  })

  it('opens a photo for staff only, straight from Telegram, without the token anywhere', async () => {
    await sendTelegram('att-photo', { photo: [{ file_id: 'kecil' }, { file_id: 'besar' }] })
    const { id } = await conversation('att-photo')
    const response = await call(`/api/sapabot/inbox/${id}`, { cookie })
    const text = await response.text()
    const message = (JSON.parse(text) as { messages: ThreadMessage[] }).messages[0]!
    expect(message.has_photo).toBe(true)
    expect(text).not.toContain('besar')
    const path = `/api/sapabot/inbox/${id}/photo?message=${encodeURIComponent(message.id)}`

    const urls: string[] = []
    let file: () => Response = () => new Response('JPEG', { headers: { 'Content-Type': 'text/html' } })
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      urls.push(url)
      if (!url.endsWith('/getFile')) return file()
      expect(JSON.parse(String(init?.body))).toEqual({ file_id: 'besar' })
      return Response.json({ ok: true, result: { file_path: 'photos/file_1.jpg' } })
    })
    const photo = await call(path, { cookie: await accountSession(cookie, 'staf-foto') })
    expect([photo.status, photo.headers.get('content-type'), photo.headers.get('x-content-type-options'), await photo.text()])
      .toEqual([200, 'image/jpeg', 'nosniff', 'JPEG'])
    expect(urls.at(-1)).toBe('https://api.telegram.org/file/bot123:ABC/photos/file_1.jpg')

    expect((await call(path)).status).toBe(401)
    const other = await conversation('att-other')
    expect((await call(`/api/sapabot/inbox/${other.id}/photo?message=${encodeURIComponent(message.id)}`, { cookie })).status).toBe(404)
    file = () => { throw new Error('cannot reach https://api.telegram.org/file/bot123:ABC/photos/file_1.jpg') }
    const failed = await call(path, { cookie })
    expect([failed.status, await failed.text()]).toEqual([502, expect.not.stringContaining('123:ABC')])
  })
})

describe('asking for a person', () => {
  it.each(['hubungi admin', 'Mau bicara sama admin', 'minta CS', 'ngomong sama orang dong', 'admin dong', 'mau ngobrol sama manusia, bukan bot'])(
    'calls the team for "%s"', async text => {
      await settings('agent', { 'sapabot.aiApiKey': null })
      await say('person', text)
      expect(sent.at(-1)!.text).toBe('Baik, tim kami akan membalas di sini.')
      expect(await inDatabase(({ sql }) => sql.exec('SELECT count(*) AS n FROM sb_tickets').one().n)).toBe(1)
    })

  it.each(['biaya admin berapa', 'gratis biaya admin dong', 'saya bicara sama orang tua dulu ya', 'saya admin toko sebelah', 'pesan 2 cs', 'Halo admin'])(
    'calls nobody for "%s"', async text => {
      await settings('agent', { 'sapabot.aiApiKey': null })
      await say('no-person', text)
      expect(sent).toEqual([])
      expect(await inDatabase(({ sql }) => sql.exec('SELECT count(*) AS n FROM sb_tickets').one().n)).toBe(0)
    })

  it('takes the words of the owner instead of the default ones', async () => {
    await settings('agent', { 'sapabot.aiApiKey': null })
    await settings('agent', { 'sapabot.escalationKeywords': 'biaya admin' })
    await say('own-words', 'hubungi admin')
    expect(sent).toEqual([])
    await say('own-words', 'biaya admin berapa')
    expect(sent).toHaveLength(1)
  })
})

it('counts a menu choice that calls the team or the AI once', async () => {
  await entry({ kind: 'menu', name: 'Menu', body: 'Pilih:', keywords: ['menu'], options: [
    { label: 'Tim', action: 'human' }, { label: 'AI', action: 'ai' }, { label: 'Jam', action: 'open', targetId: (await entry({ name: 'Jam', keywords: ['jam'] })).id },
  ] })
  for (const [index, choice] of ['1', '2', '3'].entries()) {
    await say(`count-${index}`, 'menu')
    await say(`count-${index}`, choice)
  }
  expect(await inDatabase(({ sql }) => [...sql.exec('SELECT label, hits FROM sb_auto_options ORDER BY position').raw()])).toEqual([['Tim', 1], ['AI', 1], ['Jam', 1]])
})
