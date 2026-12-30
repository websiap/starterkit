// Campaign and follow-up messages that a channel does not take: sent again when that is safe, never twice, and shown.
import { beforeEach, describe, expect, it } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { applyMigrations } from '@/server/migrations'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { claimFollowupSend } from './automation/db'
import { runFollowups } from './automation/followup'
import { NEW_MEMORY, type AutoMemory } from './auto/limits'
import { claimCampaignSend, listRecentCampaignSends, sendCampaign, type CampaignSummary } from './campaigns'
import type { ThreadMessage } from './contract'
import { inDatabase, saveTelegram } from './testing'

const HOUR = 60 * 60 * 1000
const REFUSED = () => Response.json({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, { status: 403 })
const TIMEOUT = () => { throw new DOMException('late', 'TimeoutError') }

let cookie: string
/** What Telegram does with a message to this chat, in place of taking it. */
let telegram: Record<string, () => Response>
/** Every try, taken or not. */
let tries: { chat: string; text: string }[]
let aiAnswer: () => Response
let aiAsked: string[]

const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body))
  if (String(input).startsWith('https://api.telegram.org/')) {
    tries.push({ chat: body.chat_id, text: body.text })
    return telegram[body.chat_id]?.() ?? Response.json({ ok: true })
  }
  aiAsked.push(JSON.stringify(body.messages))
  return aiAnswer()
}) as typeof fetch
const aiSays = (content: string) => () => Response.json({ choices: [{ message: { content } }], usage: { prompt_tokens: 40, completion_tokens: 15 } })

beforeEach(async () => {
  telegram = {}
  tries = []
  aiAsked = []
  aiAnswer = aiSays('Masih ada yang bisa dibantu, Kak?')
  cookie = (await bootstrapAdmin()).cookie
  await saveTelegram()
})

const inbox = async (id: string) =>
  (await (await call(`/api/sapabot/inbox/${id}`, { cookie })).json<{ messages: ThreadMessage[] }>()).messages
const customer = async (user: string, name: string) => {
  const { id } = await database(env).sapabotGetOrCreateConv('telegram', user, name)
  await database(env).sapabotAppendMessage({ conversationId: id, role: 'user', content: 'Halo', createdAt: Date.now() - 1000 })
  return id
}

describe('campaigns', () => {
  const send = (messageText = 'Diskon 20%', over = {}) =>
    sendCampaign(env, { segmentId: 'telegram_all', campaignKey: 'promo', messageText, fetchImpl, ...over })
  const history = async () => (await (await call('/api/sapabot/campaigns', { cookie })).json<{ recent: CampaignSummary[]; sentLast24h: number }>())

  it('sends again to those who refused, and never to those who got it or may have got it', async () => {
    await customer('ok', 'Ani')
    const refused = await customer('refused', 'Budi')
    const slow = await customer('slow', 'Cici')
    telegram = { refused: REFUSED, slow: TIMEOUT }
    expect(await send()).toMatchObject({ audience: 3, sent: 1, failed: 1, uncertain: 1, skippedDuplicate: 0 })

    const { recent, sentLast24h } = await history()
    expect(recent).toMatchObject([{ campaign_key: 'promo', sent: 1, failed: 1, uncertain: 1 }])
    expect(recent[0]!.problems.map(p => [p.conversation_id, p.display_name, p.uncertain]).sort()).toEqual([[refused, 'Budi', false], [slow, 'Cici', true]].sort())
    expect(recent[0]!.problems.find(p => p.conversation_id === refused)!.problem).toContain('memblokir')
    // One that nobody got leaves room in the daily limit.
    expect(sentLast24h).toBe(2)
    expect((await inbox(refused)).at(-1)).toMatchObject({ content: 'Diskon 20%', send_error: expect.stringContaining('blocked'), send_uncertain: false })
    expect((await inbox(slow)).at(-1)).toMatchObject({ content: 'Diskon 20%', send_uncertain: true })

    telegram = {}
    tries = []
    expect(await send()).toMatchObject({ sent: 1, failed: 0, uncertain: 0, skippedDuplicate: 2 })
    expect(tries.map(t => t.chat)).toEqual(['refused'])
    // One message in the thread, now without its error.
    expect((await inbox(refused)).filter(m => m.role === 'assistant')).toMatchObject([{ content: 'Diskon 20%', send_error: null }])
    expect((await history()).recent).toMatchObject([{ sent: 2, failed: 0, uncertain: 1 }])
    expect(await send()).toMatchObject({ sent: 0, skippedDuplicate: 3 })
  })

  it('leaves out a customer whose send never came back, and one who is being sent to', async () => {
    const id = await customer('cut', 'Dedi')
    // The app stopped between the claim and the answer.
    expect(await database(env).sapabotClaimCampaignSend('promo', id, 'freeform')).toBe(true)
    expect(await database(env).sapabotClaimCampaignSend('promo', id, 'freeform')).toBe(false)
    expect(await send()).toMatchObject({ sent: 0, skippedDuplicate: 1 })
    expect(tries).toEqual([])
    expect((await history()).recent[0]!.problems).toMatchObject([{ conversation_id: id, uncertain: true, error: null, problem: expect.stringContaining('mungkin sudah sampai') }])
  })

  it('sends again after a server that was off, and not after one that broke down on the way', async () => {
    await customer('off', 'Eka')
    await customer('broke', 'Fajar')
    telegram = { off: () => new Response('error code: 521', { status: 521 }), broke: () => new Response('bad gateway', { status: 502 }) }
    expect(await send()).toMatchObject({ sent: 0, failed: 1, uncertain: 1 })
    telegram = {}
    tries = []
    expect(await send()).toMatchObject({ sent: 1, skippedDuplicate: 1 })
    expect(tries.map(t => t.chat)).toEqual(['off'])
  })

  it('spends the daily limit on what may have arrived only', async () => {
    for (const user of ['a', 'b', 'c']) await customer(user, user)
    telegram = { a: REFUSED, b: REFUSED, c: REFUSED }
    expect(await send('x', { dailyCap: 1 })).toMatchObject({ failed: 3, skippedQuota: 0 })
    telegram = { a: TIMEOUT, b: TIMEOUT, c: TIMEOUT }
    expect(await send('x', { dailyCap: 1 })).toMatchObject({ uncertain: 1, skippedQuota: 2 })
  })

  it('starts no paid analysis for a message that nobody got', async () => {
    await customer('nobody', 'Gita')
    telegram = { nobody: REFUSED }
    await send()
    const tomorrow = Date.now() + 24 * 60 * 60 * 1000
    expect(await database(env).sapabotCountPendingInsights(tomorrow)).toBe(0)
    telegram = {}
    await send()
    expect(await database(env).sapabotCountPendingInsights(tomorrow)).toBe(1)
  })

  it('keeps an open menu open when the campaign did not arrive', async () => {
    const menu = await call('/api/sapabot/auto-replies', {
      method: 'POST', cookie, body: { kind: 'menu', name: 'Menu', body: 'Pilih', keywords: ['menu'], options: [{ label: 'Kopi', action: 'human', body: 'Tim kami membalas.' }] },
    })
    expect(menu.status).toBe(201)
    const write = (text: string, auto: AutoMemory) => database(env).sapabotReceive({ channel: 'telegram', channelUserId: 'menu', content: text, typed: true, auto })
    const { conversationId, auto } = await write('menu', NEW_MEMORY)
    telegram = { menu: REFUSED }
    expect(await send()).toMatchObject({ failed: 1 })
    expect((await write('1', auto)).replies.map(r => r.text)).toEqual(['Tim kami membalas.'])
    expect((await inbox(conversationId)).filter(m => m.send_error)).toHaveLength(1)
  })
})

describe('follow-ups', () => {
  const later = (hours: number) => runFollowups(env, { now: Date.now() + hours * HOUR, fetchImpl })
  const lead = async (user: string) => {
    const id = await customer(user, user)
    await database(env).sapabotAppendMessage({ conversationId: id, role: 'assistant', content: 'Paket pro Rp250.000.' })
    await inDatabase(({ sql }) => sql.exec(
      "INSERT INTO sb_conversation_insights (conversation_id, analyzed_at, sentiment, resolution, bot_score, sale_opportunity) VALUES (?, 1, 'neutral', 'abandoned', 5, 1)", id,
    ))
    return id
  }
  beforeEach(async () => {
    const changes = { 'sapabot.aiProvider': 'openai', 'sapabot.aiApiKey': 'sk-test', 'sapabot.followupEnabled': true }
    expect((await call('/api/admin/sapabot/agent/settings', { method: 'PUT', cookie, body: { changes } })).status).toBe(200)
  })

  it('tries a refused one again, with the same text and without asking the AI twice', async () => {
    const id = await lead('refused')
    telegram = { refused: REFUSED }
    expect(await later(5)).toEqual({ sent: 0, skipped: 0, errors: 1 })
    expect((await inbox(id)).at(-1)).toMatchObject({ content: 'Masih ada yang bisa dibantu, Kak?', send_error: expect.stringContaining('blocked') })
    telegram = {}
    expect(await later(5.5)).toEqual({ sent: 1, skipped: 0, errors: 0 })
    expect(aiAsked).toHaveLength(1)
    expect((await inbox(id)).filter(m => m.role === 'assistant').map(m => m.send_error)).toEqual([null, null])
    expect(await later(6)).toEqual({ sent: 0, skipped: 0, errors: 0 })
  })

  it('gives up after three tries, leaves the daily limit alone, and explains the last one in the Inbox', async () => {
    const id = await lead('blocked')
    telegram = { blocked: REFUSED }
    for (const hours of [5, 5.5, 6]) {
      expect(await later(hours)).toEqual({ sent: 0, skipped: 0, errors: 1 })
      expect(await database(env).sapabotCountFollowups24h(Date.now() + hours * HOUR)).toBe(0)
    }
    expect(await later(6.5)).toEqual({ sent: 0, skipped: 0, errors: 0 })
    expect(tries).toHaveLength(3)
    expect(aiAsked).toHaveLength(1)
    expect((await inbox(id)).filter(m => m.send_problem)).toMatchObject([{ send_problem: expect.stringContaining('memblokir'), send_uncertain: false }])
  })

  it('never repeats one that may have arrived', async () => {
    const id = await lead('slow')
    telegram = { slow: TIMEOUT }
    expect(await later(5)).toEqual({ sent: 0, skipped: 0, errors: 1 })
    telegram = {}
    expect(await later(5.5)).toEqual({ sent: 0, skipped: 0, errors: 0 })
    expect(tries).toHaveLength(1)
    expect((await inbox(id)).at(-1)).toMatchObject({ send_uncertain: true, send_problem: expect.stringContaining('mungkin sudah sampai') })
  })

  it('tries again when the AI failed or wrote nothing, three times at most', async () => {
    const id = await lead('ai')
    aiAnswer = () => new Response('down', { status: 500 })
    expect(await later(5)).toEqual({ sent: 0, skipped: 0, errors: 1 })
    aiAnswer = aiSays('```\n```')
    expect(await later(5.5)).toEqual({ sent: 0, skipped: 0, errors: 1 })
    expect((await inbox(id)).map(m => m.content)).toEqual(['Halo', 'Paket pro Rp250.000.'])
    aiAnswer = aiSays('Halo Kak!')
    expect(await later(6)).toEqual({ sent: 1, skipped: 0, errors: 0 })
    expect(tries.map(t => t.text)).toEqual(['Halo Kak!'])
  })

  it('writes a new text when the conversation went on, without the one that never arrived', async () => {
    const id = await lead('went-on')
    telegram = { 'went-on': REFUSED }
    await later(5)
    await database(env).sapabotAppendMessage({ conversationId: id, role: 'user', content: 'Ada warna lain?', createdAt: Date.now() + 1 })
    await database(env).sapabotAppendMessage({ conversationId: id, role: 'assistant', content: 'Ada merah.', createdAt: Date.now() + 2 })
    telegram = {}
    aiAnswer = aiSays('Jadi pilih yang merah, Kak?')
    expect(await later(6)).toEqual({ sent: 1, skipped: 0, errors: 0 })
    expect(aiAsked).toHaveLength(2)
    expect(aiAsked[1]).not.toContain('Masih ada yang bisa dibantu')
    expect((await inbox(id)).map(m => m.content)).toContain('Jadi pilih yang merah, Kak?')
  })
})

it('keeps every follow-up of 0.1.3 as sent (sapabot_0011_followup_status)', async () => {
  await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, { storage }) => {
    const { sql } = storage
    for (const column of ['status', 'attempts']) sql.exec(`ALTER TABLE sb_followup_sends DROP COLUMN ${column}`)
    sql.exec("DELETE FROM _migrations WHERE name = 'sapabot_0011_followup_status'")
    sql.exec("INSERT INTO sb_conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES ('c1', 'telegram', '1', 1, 1)")
    sql.exec("INSERT INTO sb_followup_sends (conversation_id, reason, sent_at) VALUES ('c1', 'hot', 5)")
    applyMigrations(storage)
    applyMigrations(storage)
    expect(sql.exec('SELECT * FROM sb_followup_sends').toArray()).toEqual([{ conversation_id: 'c1', reason: 'hot', sent_at: 5, status: 'sent', attempts: 1 }])
    expect(claimFollowupSend(sql, 'c1', 'hot')).toBe(false)
  })
})

it('keeps every campaign row of 0.1.3 as sent (sapabot_0010_campaign_status)', async () => {
  await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, { storage }) => {
    const { sql } = storage
    sql.exec('ALTER TABLE sb_template_sends DROP COLUMN status')
    sql.exec("DELETE FROM _migrations WHERE name = 'sapabot_0010_campaign_status'")
    sql.exec("INSERT INTO sb_conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES ('c1', 'telegram', '1', 1, 1), ('c2', 'gowa', '2', 1, 1)")
    sql.exec("INSERT INTO sb_messages (id, conversation_id, role, content, created_at) VALUES ('m1', 'c1', 'assistant', 'Promo', 5)")
    sql.exec("INSERT INTO sb_template_sends (campaign_key, conversation_id, kind, sent_at) VALUES ('old', 'c1', 'freeform', 5), ('old', 'c2', 'freeform', 6)")
    applyMigrations(storage)
    applyMigrations(storage)
    expect(listRecentCampaignSends(sql)).toEqual([{ campaign_key: 'old', sent: 2, failed: 0, uncertain: 0, last_sent_at: 6, problems: [] }])
    expect(sql.exec('SELECT id, content FROM sb_messages').toArray()).toEqual([{ id: 'm1', content: 'Promo' }])
    expect(claimCampaignSend(sql, 'old', 'c1', 'freeform')).toBe(false)
    expect(claimCampaignSend(sql, 'new', 'c1', 'freeform')).toBe(true)
  })
})
