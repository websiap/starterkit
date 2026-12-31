// What WhatsApp Cloud API reports about messages it took: they failed after all, or arrived (SPEC 7.7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { applyMigrations } from '@/server/migrations'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { runFollowups } from './automation/followup'
import { sendCampaign, type CampaignSummary } from './campaigns'
import { hmacSha256Hex } from './channels/shared'
import { parseWhatsAppReports } from './channels/whatsapp'
import type { InboxConversationItem, ThreadMessage } from './contract'
import { applyWaReports, forgetOldWaIds, keepWaId } from './delivery'
import { inDatabase, saveTelegram } from './testing'

const SECRET = 'test-secret'
const HOUR = 60 * 60 * 1000
const NOT_ON_WHATSAPP = { code: 131026, title: 'Message undeliverable', error_data: { details: 'Message Undeliverable.' } }
const OLD_WINDOW = { code: 131047, title: 'Re-engagement message', error_data: { details: 'More than 24 hours have passed.' } }

let cookie: string
/** Every message WhatsApp or GOWA was asked to send. WhatsApp's have the id `wamid.<number>`, counted from 1. */
let sent: { to: string; text: string; inTime: boolean }[]
/** What WhatsApp does with the next messages, in place of taking them. */
let whatsapp: (() => Response | Promise<Response>)[]
/** Owner alerts sent via Telegram. */
let ownerAlerts: string[]
let aiAnswer: string
let aiAsked: number

beforeEach(async () => {
  sent = []
  whatsapp = []
  ownerAlerts = []
  aiAnswer = 'Baik, Kak.'
  aiAsked = 0
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const body = JSON.parse(String(init?.body))
    if (url.startsWith('https://api.openai.com/')) {
      aiAsked++
      return Response.json({ choices: [{ message: { content: aiAnswer } }], usage: { prompt_tokens: 10, completion_tokens: 5 } })
    }
    if (url.startsWith('https://api.telegram.org/')) {
      ownerAlerts.push(body.text)
      return Response.json({ ok: true })
    }
    sent.push({ to: body.to ?? body.phone, text: body.text?.body ?? body.message ?? body.interactive?.body.text, inTime: init?.signal instanceof AbortSignal })
    if (!url.startsWith('https://graph.facebook.com/')) return Response.json({ code: 'SUCCESS' })
    const id = `wamid.${sent.length}`
    return await whatsapp.shift()?.() ?? Response.json({ messaging_product: 'whatsapp', messages: [{ id }] })
  })
  cookie = (await bootstrapAdmin()).cookie
  await settings('/api/admin/sapabot/agent/settings', { 'sapabot.aiProvider': 'openai', 'sapabot.aiApiKey': 'sk-test', 'sapabot.bufferSeconds': 60, 'sapabot.interChunkDelayMs': 0 })
  await settings('/api/admin/settings/sapabot-channels', {
    'sapabot.waPhoneNumberId': '1', 'sapabot.waAccessToken': 'wa-token', 'sapabot.waAppSecret': SECRET, 'sapabot.gowaBaseUrl': 'https://gowa.example.com',
  })
})
afterEach(() => vi.unstubAllGlobals())

async function settings(path: string, changes: Record<string, unknown>) {
  const response = await call(path, { method: 'PUT', cookie, body: { changes } })
  expect(await response.json()).toBeTruthy()
  expect(response.status).toBe(200)
}
async function deliver(value: Record<string, unknown>, secret = SECRET) {
  const body = { object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', ...value } }] }] }
  const signature = `sha256=${await hmacSha256Hex(secret, JSON.stringify(body))}`
  return (await call('/api/webhooks/whatsapp', { method: 'POST', body, headers: { 'x-hub-signature-256': signature } })).status
}
const status = (number: number, status: string, error?: object) => ({
  id: `wamid.${number}`, status, timestamp: '1750030073', recipient_id: '628', ...(error && { errors: [error] }),
})
/** WhatsApp reports about the message it was asked to send as this number. */
const report = async (number: number, state: string, error?: object) => expect(await deliver({ statuses: [status(number, state, error)] })).toBe(200)
const failed = (number: number, error: object = NOT_ON_WHATSAPP) => report(number, 'failed', error)

let messageId = 1
const write = (text: string, user = '628') =>
  deliver({ messages: [{ from: user, id: `in.${messageId++}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }] })
const answer = (user = '628') => runDurableObjectAlarm(env.AGENT.get(env.AGENT.idFromName(`whatsapp:${user}`)))
const conversation = async (user = '628') => (await database(env).sapabotGetOrCreateConv('whatsapp', user)).id
const inbox = async (user?: string) =>
  (await (await call(`/api/sapabot/inbox/${await conversation(user)}`, { cookie })).json<{ messages: ThreadMessage[] }>()).messages
/** The last message of the thread. */
const last = async (user?: string) => (await inbox(user)).at(-1)!
const kept = () => inDatabase(({ sql }) => sql.exec<{ wa_id: string }>('SELECT wa_id FROM sb_wa_sent ORDER BY wa_id').toArray().map(row => row.wa_id))
const ARRIVED = { send_error: null, send_problem: null, send_uncertain: false }
const FAILED = { send_problem: expect.stringMatching(/^Nomor ini tidak bisa menerima pesan WhatsApp/), send_uncertain: false }

it('reads arrivals and failures from a delivery, and leaves out what says neither', () => {
  const value = { statuses: [status(1, 'sent'), status(2, 'delivered'), status(3, 'read'), status(4, 'played'), status(5, 'failed', NOT_ON_WHATSAPP), status(6, 'failed'), { status: 'read' }, status(7, 'new-one')] }
  expect(parseWhatsAppReports({ entry: [{ changes: [{ value }, { value: { messages: [] } }] }, {}] })).toEqual([
    { waId: 'wamid.2', error: null }, { waId: 'wamid.3', error: null }, { waId: 'wamid.4', error: null },
    { waId: 'wamid.5', error: 'WhatsApp Cloud API report: {"code":131026,"title":"Message undeliverable","details":"Message Undeliverable."}' },
    { waId: 'wamid.6', error: 'WhatsApp Cloud API report: {}' },
  ])
  expect(parseWhatsAppReports(null)).toEqual([])
})

describe('a failure that WhatsApp reports later', () => {
  it('shows with an answer of the AI', async () => {
    await write('Halo')
    await answer()
    expect(await last()).toMatchObject({ content: 'Baik, Kak.', ...ARRIVED })
    await failed(1)
    expect(await last()).toMatchObject({ content: 'Baik, Kak.', send_error: expect.stringContaining('Message undeliverable'), ...FAILED })
  })

  it('shows with a fixed reply, a menu, and a reply of the team', async () => {
    const entry = { keywords: ['jam'], name: 'Jam', body: 'Buka jam 8.' }
    expect((await call('/api/sapabot/auto-replies', { method: 'POST', cookie, body: { ...entry, kind: 'reply' } })).status).toBe(201)
    expect((await call('/api/sapabot/auto-replies', {
      method: 'POST', cookie, body: { kind: 'menu', name: 'Menu', body: 'Pilih', keywords: ['menu'], options: [{ label: 'Kopi', action: 'human', body: 'Tim kami membalas.' }] },
    })).status).toBe(201)
    await write('jam')
    await write('menu')
    expect((await call(`/api/sapabot/inbox/${await conversation()}/reply`, { method: 'POST', cookie, body: { text: 'Dari tim' } })).status).toBe(200)
    expect(sent.map(message => message.text)).toEqual(['Buka jam 8.', 'Pilih', 'Dari tim'])
    for (const [number, start] of [[1, 'Buka'], [2, 'Pilih'], [3, 'Dari']] as const) {
      expect((await inbox()).find(m => m.content.startsWith(start))).toMatchObject(ARRIVED)
      await failed(number)
      expect((await inbox()).find(m => m.content.startsWith(start))).toMatchObject(FAILED)
    }
  })

  it('counts only with Meta\'s signature', async () => {
    await write('Halo')
    await answer()
    expect(await deliver({ statuses: [status(1, 'failed', NOT_ON_WHATSAPP)] }, 'other-secret')).toBe(403)
    expect(await last()).toMatchObject(ARRIVED)
  })

  it('is no message of a customer: nothing is stored, answered, or asked of the AI, and an unknown id changes nothing', async () => {
    await write('Halo')
    await answer()
    const before = await inbox()
    for (const state of ['sent', 'delivered', 'read']) await report(99, state)
    await failed(99)
    await report(1, 'sent')
    await report(1, 'delivered')
    expect(await inbox()).toEqual(before)
    expect(await answer()).toBe(false)
    expect([aiAsked, sent.length]).toEqual([1, 1])
    expect(await inDatabase(({ sql }) => sql.exec('SELECT COUNT(*) AS n FROM sb_conversations').one().n)).toBe(1)
  })

  it('is not lost when it comes before the id of the message is kept', async () => {
    whatsapp = [async () => {
      await failed(1)
      return Response.json({ messages: [{ id: 'wamid.1' }] })
    }]
    await write('Halo')
    await answer()
    expect(await last()).toMatchObject(FAILED)
  })

  it('hides no token that Meta repeats', async () => {
    await write('Halo')
    await answer()
    await failed(1, { code: 190, title: 'Bad token wa-token' })
    expect(await last()).toMatchObject({ send_error: expect.stringContaining('Bad token <TOKEN>'), send_problem: expect.stringContaining('menolak token') })
  })

  it('marks the conversation in the Inbox list until a later outgoing message arrives or succeeds', async () => {
    const listItem = async (user = '628') => {
      const id = await conversation(user)
      const { items } = await (await call('/api/sapabot/inbox', { cookie })).json<{ items: InboxConversationItem[] }>()
      return items.find(item => item.id === id)!
    }
    await write('Halo')
    await answer()
    expect((await listItem()).last_send_state).toBeNull()

    await failed(1)
    expect((await listItem()).last_send_state).toBe('failed')

    // A customer message after the failure does not clear the mark.
    await write('Kok belum balas?')
    expect((await listItem()).last_send_state).toBe('failed')

    // A later message from the bot clears the mark, even if the older message fails again later.
    await answer()
    expect((await listItem()).last_send_state).toBeNull()
    await failed(1)
    expect((await listItem()).last_send_state).toBeNull()

    // Failing the newest outgoing message brings the mark back; delivering it removes it.
    await failed(2)
    expect((await listItem()).last_send_state).toBe('failed')
    await report(2, 'delivered')
    expect((await listItem()).last_send_state).toBeNull()
  })

  it('opens one ticket per conversation, shares one 30-minute alert throttle for Gagal/Belum pasti terkirim, and never tickets campaigns', async () => {
    await saveTelegram('123:tg')
    await settings('/api/admin/settings/sapabot-channels', { 'sapabot.ownerTelegramChatId': '999' })
    const tickets = () => inDatabase(({ sql }) => sql.exec<{ summary: string; status: string }>('SELECT summary, status FROM sb_tickets ORDER BY rowid').toArray())

    // Ordinary AI reply fails later -> 1 ticket, 1 alert mentioning other conversations & Tiket Eskalasi.
    await write('Halo')
    await answer()
    await failed(1)
    expect(await tickets()).toMatchObject([{ summary: expect.stringContaining('[Gagal terkirim]'), status: 'open' }])
    expect(ownerAlerts).toHaveLength(1)
    expect(ownerAlerts[0]).toContain('Percakapan lain mungkin ikut terdampak')
    expect(ownerAlerts[0]).toContain('Tiket Eskalasi')

    // Another ordinary reply fails on the same conversation while the ticket is open -> no duplicate ticket or alert.
    await write('Lagi?')
    await answer()
    await failed(2)
    expect(await tickets()).toHaveLength(1)
    expect(ownerAlerts).toHaveLength(1)

    // Another conversation fails within 30 minutes (even as Belum pasti terkirim) -> gets its ticket, shares the 30-min throttle.
    const thirdId = await database(env).sapabotAppendMessage({ conversationId: await conversation('630'), role: 'assistant', content: 'Hai' })
    await database(env).sapabotSetSendError(thirdId, 'Kanal tidak menjawab dalam 15 detik.')
    expect(await tickets()).toHaveLength(2)
    expect(ownerAlerts).toHaveLength(1)

    // After 30 minutes, a new conversation failure alerts again.
    await inDatabase(({ sql }) => sql.exec("UPDATE sb_rate SET reset_at = 0 WHERE key = 'outage-alert:send'"))
    await write('Halo?', '631')
    await answer('631')
    await failed(3)
    expect(await tickets()).toHaveLength(3)
    expect(ownerAlerts).toHaveLength(2)

    // Campaign failure on another conversation -> no ticket, no alert.
    await database(env).sapabotAppendMessage({ conversationId: await conversation('629'), role: 'user', content: 'Hai' })
    await sendCampaign(env, { segmentId: 'in_window_24h', campaignKey: 'promo-1', messageText: 'Diskon' })
    await failed(4)
    await failed(5)
    await failed(6)
    await failed(7)
    expect(await tickets()).toHaveLength(3)
    expect(ownerAlerts).toHaveLength(2)
  })

  it('opens one ticket and alerts once when a failure report arrives before keepWaId', async () => {
    await saveTelegram('123:tg')
    await settings('/api/admin/settings/sapabot-channels', { 'sapabot.ownerTelegramChatId': '999' })
    whatsapp = [async () => {
      await failed(1)
      return Response.json({ messages: [{ id: 'wamid.1' }] })
    }]
    await write('Halo')
    await answer()
    const tickets = await inDatabase(({ sql }) => sql.exec<{ summary: string }>('SELECT summary FROM sb_tickets').toArray())
    expect(tickets).toMatchObject([{ summary: expect.stringContaining('[Gagal terkirim]') }])
    expect(ownerAlerts).toHaveLength(1)
  })

  it('uses an index for the newest outgoing send_error in the Inbox list', async () => {
    const plan = await inDatabase(({ sql }) =>
      sql.exec<{ detail: string }>(
        `EXPLAIN QUERY PLAN
         SELECT c.*,
                (SELECT m.send_error FROM sb_messages m WHERE m.conversation_id = c.id AND m.role IN ('assistant', 'owner') ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1) AS last_out_error
         FROM sb_conversations c
         ORDER BY c.last_message_at DESC
         LIMIT 50`,
      ).toArray().map(r => r.detail),
    )
    expect(plan.some(d => d.includes('USING INDEX idx_sb_msg_conv_created'))).toBe(true)
    expect(plan.some(d => d.includes('SCAN m'))).toBe(false)
  })
})

describe('reports late, twice, and out of order', () => {
  beforeEach(async () => {
    await write('Halo')
    await answer()
  })

  it.each([
    ['failed, failed', [['failed', NOT_ON_WHATSAPP], ['failed', OLD_WINDOW]], FAILED],
    ['failed, sent', [['failed', NOT_ON_WHATSAPP], ['sent']], FAILED],
    ['delivered, failed', [['delivered'], ['failed', NOT_ON_WHATSAPP]], ARRIVED],
    ['read without delivered, failed', [['read'], ['failed', NOT_ON_WHATSAPP]], ARRIVED],
    ['failed, delivered', [['failed', NOT_ON_WHATSAPP], ['delivered']], ARRIVED],
    ['failed, read, failed, delivered', [['failed', NOT_ON_WHATSAPP], ['read'], ['failed', NOT_ON_WHATSAPP], ['delivered']], ARRIVED],
  ] as [string, [string, object?][], object][])('%s', async (_, reports, expected) => {
    for (const [state, error] of reports) await report(1, state, error)
    expect(await last()).toMatchObject(expected)
  })

  it('takes several in one delivery in their order', async () => {
    expect(await deliver({ statuses: [status(1, 'failed', NOT_ON_WHATSAPP), status(1, 'delivered'), status(1, 'failed', NOT_ON_WHATSAPP)] })).toBe(200)
    expect(await last()).toMatchObject(ARRIVED)
  })
})

describe('an answer in several parts', () => {
  beforeEach(async () => {
    aiAnswer = 'Satu.\n\nDua.\n\nTiga.'
    await write('Halo')
  })

  it('says which parts did not arrive, and forgets one that did', async () => {
    await answer()
    expect(sent.map(message => message.text)).toEqual(['Satu.', 'Dua.', 'Tiga.'])
    await report(1, 'delivered')
    await failed(2)
    expect(await last()).toMatchObject({ send_problem: expect.stringMatching(/^Bagian 2 dari 3 tidak sampai\. Nomor ini/), send_uncertain: false })
    await failed(3)
    await failed(2)
    expect((await last()).send_problem).toMatch(/^Bagian 2 dan 3 dari 3 tidak sampai\. /)
    await report(3, 'delivered')
    expect((await last()).send_problem).toMatch(/^Bagian 2 dari 3 tidak sampai\. /)
    await report(2, 'read')
    expect(await last()).toMatchObject(ARRIVED)
  })

  it('reads as failed as a whole when no part arrived', async () => {
    await answer()
    for (const number of [3, 1, 2]) await failed(number)
    expect(await last()).toMatchObject(FAILED)
  })

  it('stays uncertain when a later part got no answer', async () => {
    whatsapp = [() => Response.json({ messages: [{ id: 'wamid.1' }] }), () => { throw new DOMException('late', 'TimeoutError') }]
    await answer()
    expect(await last()).toMatchObject({ send_uncertain: true })
    await failed(1)
    expect(await last()).toMatchObject({ send_uncertain: true })
    await report(1, 'delivered')
    expect(await last()).toMatchObject({ send_uncertain: true })
  })
})

it('leaves the reason that the sending itself ran into', async () => {
  const message = await database(env).sapabotAppendMessage({ conversationId: await conversation(), role: 'assistant', content: 'Halo' })
  await database(env).sapabotKeepWaId('wamid.1', message)
  await database(env).sapabotSetSendError(message, 'Kanal tidak menjawab dalam 15 detik.')
  await failed(1)
  expect(await last()).toMatchObject({ send_error: 'Kanal tidak menjawab dalam 15 detik.', send_uncertain: true })
})

describe('campaigns', () => {
  const send = () => sendCampaign(env, { segmentId: 'in_window_24h', campaignKey: 'promo: akhir tahun', messageText: 'Diskon 20%' })
  const history = async () => (await (await call('/api/sapabot/campaigns', { cookie })).json<{ recent: CampaignSummary[]; sentLast24h: number }>())
  beforeEach(async () => {
    for (const user of ['628', '629']) await database(env).sapabotAppendMessage({ conversationId: await conversation(user), role: 'user', content: 'Halo' })
  })

  it('shows who did not get it, and sends again with the same code to that customer only', async () => {
    expect(await send()).toMatchObject({ sent: 2, failed: 0 })
    const refused = sent[0]!.to
    await failed(1)
    await report(2, 'delivered')
    const { recent, sentLast24h } = await history()
    expect(recent).toMatchObject([{ sent: 1, failed: 1, uncertain: 0, problems: [{ channel_user_id: refused, uncertain: false, problem: FAILED.send_problem }] }])
    expect(sentLast24h).toBe(1)
    expect(await last(refused)).toMatchObject(FAILED)

    expect(await send()).toMatchObject({ sent: 1, skippedDuplicate: 1 })
    expect(sent[2]!.to).toBe(refused)
    // Meta repeats the report about the first try: the second one is out, and must not be sent a third time.
    await failed(1)
    expect((await history()).recent).toMatchObject([{ sent: 2, failed: 0 }])
    expect(await send()).toMatchObject({ sent: 0, skippedDuplicate: 2 })
    expect((await inbox(refused)).filter(m => m.role === 'assistant')).toMatchObject([ARRIVED])
  })

  it('never sends again once any try arrived, whatever is reported after', async () => {
    await send()
    const user = sent[0]!.to
    await failed(1)
    await send()
    await failed(3)
    expect((await history()).recent).toMatchObject([{ sent: 1, failed: 1 }])
    await report(1, 'delivered')
    expect((await history()).recent).toMatchObject([{ sent: 2, failed: 0 }])
    expect(await last(user)).toMatchObject(ARRIVED)

    expect(await send()).toMatchObject({ sent: 0, skippedDuplicate: 2 })
  })

  it('ignores the failure of the second try when the first one arrived', async () => {
    await send()
    await failed(1)
    await send()
    await report(1, 'delivered')
    await failed(3)
    expect(await send()).toMatchObject({ sent: 0, skippedDuplicate: 2 })
  })

  it('keeps an arrival that is reported while the second try is on its way', async () => {
    await send()
    const user = sent[0]!.to
    await failed(1)
    whatsapp = [async () => {
      await report(1, 'delivered')
      return Response.json({ error: { message: 'x', code: 131047 } }, { status: 400 })
    }]
    await send()
    expect((await history()).recent).toMatchObject([{ sent: 2, failed: 0 }])
    expect(await last(user)).toMatchObject(ARRIVED)
    expect(await send()).toMatchObject({ sent: 0, skippedDuplicate: 2 })
  })

  it('leaves alone a customer whose send got no answer', async () => {
    whatsapp = [() => { throw new DOMException('late', 'TimeoutError') }]
    expect(await send()).toMatchObject({ sent: 1, uncertain: 1 })
    await failed(1)
    expect((await history()).recent).toMatchObject([{ sent: 1, failed: 0, uncertain: 1 }])
  })

  it('counts a message as sent when Meta took it with an answer that cannot be read', async () => {
    whatsapp = [() => new Response('ok')]
    expect(await send()).toMatchObject({ sent: 2, failed: 0, uncertain: 0 })
    expect(await kept()).toEqual(['wamid.2'])
  })
})

describe('follow-ups', () => {
  const later = (hours: number) => runFollowups(env, { now: Date.now() + hours * HOUR })
  beforeEach(async () => {
    await settings('/api/admin/sapabot/agent/settings', { 'sapabot.followupEnabled': true })
    const id = await conversation()
    await database(env).sapabotAppendMessage({ conversationId: id, role: 'user', content: 'Berapa?', createdAt: Date.now() - 2000 })
    await database(env).sapabotAppendMessage({ conversationId: id, role: 'assistant', content: 'Rp250.000.', createdAt: Date.now() - 1000 })
    await inDatabase(({ sql }) => sql.exec(
      "INSERT INTO sb_conversation_insights (conversation_id, analyzed_at, sentiment, resolution, bot_score, sale_opportunity) VALUES (?, 1, 'neutral', 'abandoned', 5, 1)", id,
    ))
  })

  it('go out again after a reported failure, three times in all, with one text', async () => {
    for (const [index, hours] of [5, 5.5, 6].entries()) {
      expect(await later(hours)).toMatchObject({ sent: 1 })
      expect(await last()).toMatchObject(ARRIVED)
      await failed(index + 1)
      expect(await last()).toMatchObject(FAILED)
    }
    expect(await later(6.5)).toMatchObject({ sent: 0, errors: 0 })
    expect(aiAsked).toBe(1)
    expect((await inbox()).filter(m => m.role === 'assistant')).toHaveLength(2)
  })

  it('stay sent without a report, after an arrival, and after a repeat about an earlier try', async () => {
    await later(5)
    expect(await later(5.5)).toMatchObject({ sent: 0 })
    await failed(1)
    expect(await later(6)).toMatchObject({ sent: 1 })
    await failed(1)
    expect(await later(6.5)).toMatchObject({ sent: 0 })
    await report(2, 'read')
    await failed(2)
    expect(await later(7)).toMatchObject({ sent: 0 })
  })
})

describe('the free plan', () => {
  /** Rows read and written by one report. */
  const cost = (run: (sql: SqlStorage) => { changed: boolean }) => inDatabase(({ sql }) => {
    const cursors: SqlStorageCursor<Record<string, SqlStorageValue>>[] = []
    const counted = { exec: (query: string, ...values: unknown[]) => { const cursor = sql.exec(query, ...values); cursors.push(cursor); return cursor } } as unknown as SqlStorage
    const { changed } = run(counted)
    return { read: cursors.reduce((sum, c) => sum + c.rowsRead, 0), written: cursors.reduce((sum, c) => sum + c.rowsWritten, 0), changed }
  })
  const one = (waId: string, error: string | null) => cost(sql => applyWaReports(sql, [{ waId, error }]))

  it('pays one row for a message and one for its arrival, and nothing for what comes after', async () => {
    const id = await conversation()
    const message = await database(env).sapabotAppendMessage({ conversationId: id, role: 'assistant', content: 'Halo' })
    const second = await database(env).sapabotAppendMessage({ conversationId: id, role: 'assistant', content: 'Lagi' })
    expect(await cost(sql => keepWaId(sql, 'w1', message))).toMatchObject({ written: 1, changed: false })
    expect(await one('w1', null)).toMatchObject({ written: 1, changed: false })
    expect(await one('w1', null)).toEqual({ read: 0, written: 0, changed: false })
    // First failure opens one ticket (+4 rows: sb_tickets row, PK autoindex, status index, open_ticket_id) and claims the 30-min alert throttle (+2 rows: sb_rate row + PK autoindex); repeat writes 0.
    await database(env).sapabotKeepWaId('w2', message)
    expect(await one('w2', 'WhatsApp Cloud API report: {}')).toMatchObject({ written: 8, changed: true })
    expect(await one('w2', 'WhatsApp Cloud API report: {}')).toMatchObject({ written: 0, changed: false })
    // Second failure while the ticket is open writes only sb_wa_sent and send_error.
    await database(env).sapabotKeepWaId('w3', second)
    expect(await one('w3', 'WhatsApp Cloud API report: {}')).toMatchObject({ written: 2, changed: true })
  })

  it('refreshes the pages of the staff only when something they see changed', async () => {
    await write('Halo')
    await answer()
    const frames: string[] = []
    const socket = (await call('/api/sapabot/live', { cookie, headers: { upgrade: 'websocket' } })).webSocket!
    socket.accept()
    socket.addEventListener('message', event => { frames.push(JSON.parse(String(event.data)).method ?? 'ready') })
    await vi.waitFor(() => expect(frames).toEqual(['ready']))
    await report(1, 'sent')
    await report(99, 'delivered')
    await failed(99)
    await failed(1)
    await failed(1)
    await vi.waitFor(() => expect(frames).toEqual(['ready', 'sapabotWaReports']))
    await report(1, 'delivered')
    await vi.waitFor(() => expect(frames).toEqual(['ready', 'sapabotWaReports', 'sapabotWaReports']))
    socket.close()
  })

  it('forgets ids after 30 days, reported or not', async () => {
    await inDatabase(({ sql }) => {
      const day = 24 * HOUR
      keepWaId(sql, 'old', 'm', 1, 1, 0)
      applyWaReports(sql, [{ waId: 'old-unknown', error: 'x' }], 0)
      keepWaId(sql, 'young', 'm', 1, 1, 2 * day)
      forgetOldWaIds(sql, 31 * day)
    })
    expect(await kept()).toEqual(['young'])
  })
})

it('waits 15 seconds at most for WhatsApp and GOWA, for the AI and the team too', async () => {
  await write('Halo')
  await answer()
  const { id } = await database(env).sapabotGetOrCreateConv('gowa', '628@s.whatsapp.net')
  for (const to of [id, await conversation()]) expect((await call(`/api/sapabot/inbox/${to}/reply`, { method: 'POST', cookie, body: { text: 'Hai' } })).status).toBe(200)
  expect(sent.map(message => message.inTime)).toEqual([true, true, true])

  whatsapp = [() => { throw new DOMException('late', 'TimeoutError') }]
  const late = await call(`/api/sapabot/inbox/${await conversation()}/reply`, { method: 'POST', cookie, body: { text: 'Hai' } })
  expect(late.status).toBe(502)
  expect(await late.json()).toMatchObject({ error: expect.stringContaining('mungkin sudah sampai') })
})

it('keeps every row of 0.1.4 (sapabot_0012_wa_sent), and no report changes them', async () => {
  await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, { storage }) => {
    const { sql } = storage
    sql.exec('DROP TABLE sb_wa_sent')
    sql.exec("DELETE FROM _migrations WHERE name = 'sapabot_0012_wa_sent'")
    sql.exec("INSERT INTO sb_conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES ('c1', 'whatsapp', '1', 1, 1), ('c2', 'whatsapp', '2', 1, 1)")
    sql.exec(`INSERT INTO sb_messages (id, conversation_id, role, content, send_error, created_at) VALUES
      ('m1', 'c1', 'assistant', 'Halo', NULL, 5), ('c1:campaign:old', 'c1', 'assistant', 'Promo', NULL, 6),
      ('c2:campaign:old', 'c2', 'assistant', 'Promo', 'WhatsApp Cloud API HTTP 400: {"error":{"code":131047}}', 6), ('c1:followup', 'c1', 'assistant', 'Hai', NULL, 7)`)
    sql.exec("INSERT INTO sb_template_sends (campaign_key, conversation_id, kind, sent_at, status) VALUES ('old', 'c1', 'freeform', 6, 'sent'), ('old', 'c2', 'freeform', 6, 'failed')")
    sql.exec("INSERT INTO sb_followup_sends (conversation_id, reason, sent_at, status, attempts) VALUES ('c1', 'hot', 7, 'sent', 2)")
    const rows = () => ['sb_conversations', 'sb_messages', 'sb_template_sends', 'sb_followup_sends'].map(table => sql.exec(`SELECT * FROM ${table}`).toArray())
    const before = rows()
    applyMigrations(storage)
    applyMigrations(storage)
    expect(rows()).toEqual(before)
    expect(applyWaReports(sql, [{ waId: 'wamid.old', error: 'WhatsApp Cloud API report: {}' }, { waId: 'wamid.old', error: null }]).changed).toBe(false)
    expect(rows()).toEqual(before)
    expect(sql.exec('SELECT * FROM sb_wa_sent').toArray()).toEqual([])
  })
})
