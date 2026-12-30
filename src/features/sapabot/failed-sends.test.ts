// Campaign messages that a channel does not take: sent again when that is safe, never twice, and shown.
import { beforeEach, describe, expect, it } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { applyMigrations } from '@/server/migrations'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { NEW_MEMORY, type AutoMemory } from './auto/limits'
import { claimCampaignSend, listRecentCampaignSends, sendCampaign, type CampaignSummary } from './campaigns'
import type { ThreadMessage } from './contract'
import { saveTelegram } from './testing'

const REFUSED = () => Response.json({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, { status: 403 })
const TIMEOUT = () => { throw new DOMException('late', 'TimeoutError') }

let cookie: string
/** What Telegram does with a message to this chat, in place of taking it. */
let telegram: Record<string, () => Response>
/** Every try, taken or not. */
let tries: { chat: string; text: string }[]

const fetchImpl = (async (_: RequestInfo | URL, init?: RequestInit) => {
  const body = JSON.parse(String(init?.body))
  tries.push({ chat: body.chat_id, text: body.text })
  return telegram[body.chat_id]?.() ?? Response.json({ ok: true })
}) as typeof fetch

beforeEach(async () => {
  telegram = {}
  tries = []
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
