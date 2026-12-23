// Incoming messages from webhook to answer: nothing lost, nothing stored or answered twice (SPEC 7.3 and 7.7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env, runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { applyMigrations, migrations } from '@/server/migrations'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { analyzePendingConversations } from './automation/insights'

type AiRequest = { messages: { role: string; content: string }[] }
type AiReply = string | { tool: string; args: unknown }

let sent: { chat_id: string; text: string }[]
let aiRequests: AiRequest[]
/** Answers one AI request. A test replaces it to do something while the AI "works". */
let ai: (request: AiRequest) => AiReply | Promise<AiReply>
let updateId = 1
let cookie: string

beforeEach(async () => {
  sent = []
  aiRequests = []
  ai = () => 'Baik, Kak.'
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.startsWith('https://api.telegram.org/')) {
      sent.push(JSON.parse(String(init?.body)))
      return Response.json({ ok: true })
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
  await settings('sapabot-channels', { 'sapabot.telegramBotToken': '123:ABC' })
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
const conversation = (user: string) => database(env).sapabotGetOrCreateConv('telegram', user)
const say = (user: string, text: string, id = updateId++) =>
  call('/api/webhooks/telegram', {
    method: 'POST',
    body: { update_id: id, message: { chat: { id: user, type: 'private' }, from: { first_name: 'Rani' }, text } },
  })
async function thread(user: string) {
  const conv = await conversation(user)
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
