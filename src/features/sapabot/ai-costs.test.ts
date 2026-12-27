// Every request to the owner's AI counts for the month and its limit, and work that no customer waits for stops there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { applyMigrations } from '@/server/migrations'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { monthAiCostUsd } from './ai-usage'
import { analyzePendingConversations } from './automation/insights'
import { runFlywheel } from './automation/flywheel'
import { runFollowups } from './automation/followup'
import { inDatabase, saveTelegram } from './testing'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const INSIGHT = JSON.stringify({ summary: 'Tanya jam buka.', missed_kb: null, lesson: null })
/** gpt-4o-mini: 0.15 USD for a million tokens. */
const usage = { prompt_tokens: 1_000_000, completion_tokens: 0 }
const COST = 0.15
const answer = (content: string) => Response.json({ choices: [{ message: { content } }], usage })

let cookie = ''
let prompts: string[] = []
let ai: (prompt: string) => Response
beforeEach(async () => {
  prompts = []
  ai = () => answer(INSIGHT)
  vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).startsWith('https://api.telegram.org/')) return Response.json({ ok: true, result: {} })
    const { messages } = JSON.parse(String(init?.body)) as { messages: { content: string }[] }
    prompts.push(messages.at(-1)!.content)
    return ai(prompts.at(-1)!)
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  cookie = (await bootstrapAdmin()).cookie
  await change({ 'sapabot.aiProvider': 'openai', 'sapabot.aiApiKey': 'sk-test' })
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function change(changes: Record<string, unknown>) {
  expect((await call('/api/admin/sapabot/agent/settings', { method: 'PUT', cookie, body: { changes } })).status).toBe(200)
}
const post = (path: string, body: unknown = {}, as = cookie) => call(`/api/${path}`, { method: 'POST', cookie: as, body })
const report = async () => {
  const { monthSpentUsd, byPurpose } = await (await call('/api/admin/sapabot/costs', { cookie })).json<{ monthSpentUsd: number; byPurpose: { purpose: string; calls: number; cost_usd: number }[] }>()
  return { monthSpentUsd, used: Object.fromEntries(byPurpose.map(row => [row.purpose, row.calls])) }
}
/** A conversation that ended four hours ago. */
const idle = (id: string, roles = ['user', 'assistant'], ago = 4 * HOUR) => inDatabase(({ sql }) => {
  sql.exec("INSERT OR IGNORE INTO sb_conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES (?, 'telegram', ?, 1, ?)", id, id, Date.now() - ago)
  roles.forEach((role, i) => sql.exec('INSERT INTO sb_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)', crypto.randomUUID(), id, role, `isi ${id}`, Date.now() - ago + i))
})
const missed = (question: string, id = question) => database(env).sapabotUpsertInsight({
  conversationId: id, analyzedAt: Date.now(), sentiment: 'neutral', resolution: 'resolved', botScore: 3, topics: [], summary: 'x', missedKb: question, saleOpportunity: false, customerFacts: [],
})

describe('what counts', () => {
  it('names each use of the key in Biaya AI, and adds all of them up once', async () => {
    await saveTelegram()
    await change({ 'sapabot.followupEnabled': true })
    await idle('c1', ['user', 'owner', 'assistant'])
    await post('sapabot/insights/analyze')
    await post('sapabot/improvements/run')
    await inDatabase(({ sql }) => sql.exec('UPDATE sb_conversation_insights SET sale_opportunity = 1'))
    ai = () => answer('Halo, Kak.')
    expect(await runFollowups(env)).toMatchObject({ sent: 1 })
    expect(await (await post('sapabot/inbox/c1/suggest')).json()).toEqual({ suggestion: 'Halo, Kak.' })
    await post('sapabot/playground', { messages: [{ role: 'user', content: 'Halo' }] })
    await post('admin/sapabot/ai/test')
    const { used, monthSpentUsd } = await report()
    expect(used).toEqual({ analysis: 1, improvement: 1, followup: 1, suggestion: 1, playground: 1, test: 1 })
    expect(prompts).toHaveLength(6)
    expect(monthSpentUsd).toBeCloseTo(6 * COST, 9)
    expect((await database(env).sapabotAiConfig()).monthSpentUsd).toBeCloseTo(6 * COST, 9)
  })

  it('counts a failed request when the provider told its tokens, and the second try too', async () => {
    ai = () => prompts.length === 1 ? Response.json({ error: { message: 'overloaded' }, usage }) : answer('Halo')
    expect((await post('sapabot/playground', { messages: [{ role: 'user', content: 'Halo' }] })).status).toBe(200)
    expect(await report()).toMatchObject({ used: { playground: 2 }, monthSpentUsd: 2 * COST })
    ai = () => Response.json({ error: { message: 'down' }, usage }, { status: 500 })
    expect(await (await post('admin/sapabot/ai/test')).json()).toMatchObject({ ok: false })
    expect((await report()).used).toEqual({ playground: 2, test: 1 })
    // No tokens told, nothing to count.
    ai = () => new Response('Bad gateway', { status: 502 })
    await post('admin/sapabot/ai/test')
    expect((await report()).used).toEqual({ playground: 2, test: 1 })
  }, 15_000)

  it('sums a month from a few rows, however many answers there were', async () => {
    const db = database(env)
    for (let i = 0; i < 40; i++) await db.sapabotRecordAiUsage('answer', [{ model: 'gpt-4o-mini', usage: { input: 1000, cached: 0, output: 0 } }])
    await db.sapabotRecordAiUsage('answer', [{ model: 'gpt-4o', usage: { input: 1_000_000, cached: 0, output: 0 } }], Date.now() - 40 * DAY)
    await inDatabase(({ sql }) => {
      expect(monthAiCostUsd(sql)).toBeCloseTo(40 * 1000 * 0.15e-6, 9)
      expect(sql.exec('SELECT count(*) AS n FROM sb_ai_usage').one().n).toBe(2)
    })
  })
})

describe('the limit', () => {
  it.each(['economy', 'stop'])('ends a night of analysis between two conversations (%s)', async choice => {
    await change({ 'sapabot.aiMonthlyBudgetUsd': 2 * COST, 'sapabot.aiOverBudget': choice })
    for (const id of ['a', 'b', 'c', 'd']) await idle(id, ['user', 'owner'])
    await missed('Bisa COD?', 'd')
    expect(await analyzePendingConversations(env, { limit: 30 })).toMatchObject({ analyzed: 2, problem: expect.stringContaining('Batas biaya AI bulan ini sudah tercapai') })
    expect(await runFlywheel(env)).toMatchObject({ created: 0, problem: expect.stringContaining('Batas biaya') })
    expect(prompts).toHaveLength(2)
    for (const path of ['sapabot/insights/analyze', 'sapabot/improvements/run']) {
      const refused = await post(path)
      expect([refused.status, (await refused.json<{ error: string }>()).error]).toEqual([400, expect.stringContaining('Biaya AI')])
    }
    for (const page of ['improvements', 'insights']) {
      expect(await (await call(`/api/sapabot/${page}`, { cookie })).json()).toMatchObject({ noAi: expect.stringContaining('Batas biaya') })
    }
    // What staff ask for follows the owner's choice, as answers do.
    expect((await post('sapabot/playground', { messages: [{ role: 'user', content: 'Halo' }] })).status).toBe(choice === 'stop' ? 400 : 200)
  })

  it('leaves a customer their one follow-up for when there is money again', async () => {
    await saveTelegram()
    await change({ 'sapabot.followupEnabled': true })
    await change({ 'sapabot.aiMonthlyBudgetUsd': COST })
    for (const id of ['a', 'b']) {
      await idle(id)
      await missed('x', id)
    }
    await inDatabase(({ sql }) => sql.exec('UPDATE sb_conversation_insights SET sale_opportunity = 1'))
    ai = () => answer('Masih ada yang bisa dibantu?')
    expect(await runFollowups(env)).toMatchObject({ sent: 1 })
    expect(await runFollowups(env)).toMatchObject({ sent: 0 })
    await change({ 'sapabot.aiMonthlyBudgetUsd': 0 })
    expect(await runFollowups(env)).toMatchObject({ sent: 1 })
    expect(prompts).toHaveLength(2)
  })
})

describe('the search for improvements', () => {
  it('asks nothing about questions and takeovers that have a proposal, and reaches the new ones behind them', async () => {
    const db = database(env)
    const known = async (kind: 'kb_entry' | 'leccion', fingerprint: string, i: number) => {
      const id = await db.sapabotCreateSuggestion({ kind, fingerprint, title: 'x', payload: {} })
      if (i % 3) await db.sapabotSetSuggestionStatus(id!, i % 3 === 1 ? 'applied' : 'dismissed')
    }
    for (let i = 0; i < 12; i++) {
      for (const twice of [1, 2]) { await idle(`q${i}-${twice}`); await missed(`Lama ${i}?`, `q${i}-${twice}`) }
      await known('kb_entry', `Lama ${i}?`, i)
      await idle(`team${i}`, ['user', 'owner'], HOUR)
      await known('leccion', `team${i}`, i)
    }
    await idle('q-new'); await missed('Baru?', 'q-new')
    await idle('team-new', ['user', 'owner'], 2 * DAY)
    ai = prompt => answer(prompt.includes('Baru?') ? '{"title":"Baru","content":"Isi."}' : '{"lesson":"Sebut jam buka."}')
    expect(await runFlywheel(env)).toMatchObject({ created: 2, errors: 0 })
    expect(prompts).toEqual([expect.stringContaining('Baru?'), expect.stringContaining('isi team-new')])
    expect(await runFlywheel(env)).toMatchObject({ created: 0 })
    expect(prompts).toHaveLength(2)
  })

  it('asks again about a takeover without a lesson only after a new message of the team', async () => {
    await idle('t', ['user', 'owner'])
    await runFlywheel(env)
    await runFlywheel(env, { now: Date.now() + 5 * DAY })
    expect(prompts).toHaveLength(1)
    await idle('t', ['user'], 2 * HOUR)
    await runFlywheel(env)
    expect(prompts).toHaveLength(1)
    await idle('t', ['owner'], HOUR)
    await runFlywheel(env)
    expect(prompts).toHaveLength(2)
  })
})

describe('an unusable answer', () => {
  const NOT_USABLE = ['Maaf, saya tidak bisa.', '{"summary":""}', '{"title":"x","content":5}', '']
  /** As if the provider were down: nothing came back that could be judged. */
  const NO_ANSWER = [() => new Response('', { status: 503 }), () => Response.json({}), () => { throw new TypeError('network') }]
  const grade = () => analyzePendingConversations(env, { fetchImpl: globalThis.fetch })
  const improve = () => runFlywheel(env, { fetchImpl: globalThis.fetch })

  it.each(NOT_USABLE)('leaves a conversation out of the analysis until a new message comes: %j', async content => {
    await idle('odd', ['user', 'assistant'], 4 * HOUR)
    await idle('good', ['user', 'assistant'], 5 * HOUR)
    ai = prompt => answer(prompt.includes('isi odd') ? content : INSIGHT)
    expect(await grade()).toMatchObject({ analyzed: 1, errors: 1, pending: 0, problem: expect.stringContaining('dilewati sampai ada pesan baru') })
    expect(await grade()).toMatchObject({ analyzed: 0, errors: 0, pending: 0, problem: null })
    expect(prompts).toHaveLength(2)
    await inDatabase(({ sql }) => sql.exec("UPDATE sb_conversations SET last_message_at = ? WHERE id = 'odd'", Date.now() - 3.5 * HOUR))
    ai = () => answer(INSIGHT)
    expect(await grade()).toMatchObject({ analyzed: 1, pending: 0 })
  })

  it.each(NOT_USABLE)('leaves a question out of the search until it is asked again: %j', async content => {
    await idle('q1'); await idle('q2'); await missed('Bisa kirim?', 'q1')
    ai = () => answer(content)
    expect(await improve()).toMatchObject({ created: 0, errors: 1, problem: expect.stringContaining('dilewati sampai ditanyakan lagi') })
    expect(await improve()).toMatchObject({ created: 0, errors: 0, problem: null })
    expect(prompts).toHaveLength(1)
    await missed('Bisa kirim?', 'q2')
    ai = () => answer('{"title":"Kirim","content":"Bisa."}')
    expect(await improve()).toMatchObject({ created: 1 })
  })

  it('leaves a takeover out until the team writes again', async () => {
    await idle('t', ['user', 'owner'])
    ai = () => answer('Tidak ada.')
    expect(await improve()).toMatchObject({ errors: 1, problem: expect.stringContaining('sampai tim membalas lagi') })
    expect(await improve()).toMatchObject({ errors: 0 })
    expect(prompts).toHaveLength(1)
    await idle('t', ['owner'], HOUR)
    await improve()
    expect(prompts).toHaveLength(2)
  })

  it.each(NO_ANSWER)('is not the same as no answer: then everything is asked again (%#)', async failing => {
    await idle('c', ['user', 'owner']); await idle('q'); await missed('Bisa kirim?', 'q')
    await inDatabase(({ sql }) => sql.exec("DELETE FROM sb_messages WHERE conversation_id = 'q'"))
    ai = failing
    expect(await grade()).toMatchObject({ analyzed: 0, errors: 1, pending: 1 })
    expect(await improve()).toMatchObject({ created: 0, errors: 2 })
    ai = prompt => answer(prompt.includes('Bisa kirim?') ? '{"title":"Kirim","content":"Bisa."}' : prompt.includes('aturan operasional') ? '{"lesson":"Sebut jam buka."}' : INSIGHT)
    expect(await grade()).toMatchObject({ analyzed: 1 })
    expect(await improve()).toMatchObject({ created: 2, errors: 0 })
  })
})

describe('the buttons', () => {
  const BUTTONS = ['sapabot/insights/analyze', 'sapabot/improvements/run']

  it.each(BUTTONS)('say what is missing instead of "selesai": %s', async path => {
    await idle('c', ['user', 'owner'])
    await change({ 'sapabot.aiApiKey': null })
    const noKey = await post(path)
    expect([noKey.status, await noKey.json()]).toEqual([400, { error: 'Kunci API penyedia AI belum diisi. Pemilik bisa mengisinya di Agen Saya, bagian Koneksi AI.' }])
    await change({ 'sapabot.aiApiKey': 'sk-wrong' })
    ai = () => Response.json({ error: { message: 'Incorrect API key provided: sk-wrong' } }, { status: 401 })
    const refused = await post(path)
    const { error } = await refused.json<{ error: string }>()
    expect([refused.status, error]).toEqual([502, expect.stringContaining('menolak kuncinya')])
    expect(error).not.toContain('sk-')
  }, 15_000)

  it.each(BUTTONS)('work for the Pemilik, but not again and again, and cost nothing when the Tim CS tries: %s', async path => {
    const staff = await accountSession(cookie)
    await idle('c', ['user', 'owner'])
    expect((await post(path, {}, staff)).status).toBe(403)
    expect(prompts).toHaveLength(0)
    const [first, second] = await Promise.all([post(path), post(path)])
    expect([first.status, second.status].sort()).toEqual([200, 429])
    expect((await post(path)).status).toBe(429)
    expect(prompts).toHaveLength(1)
    await inDatabase(({ sql }) => sql.exec('UPDATE sb_rate SET reset_at = reset_at - 60000'))
    expect((await post(path)).status).toBe(200)
  })

  it('give up after three failures in a row, and tell of a part that worked', async () => {
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) await idle(id)
    ai = () => prompts.length === 1 ? answer(INSIGHT) : new Response('', { status: 503 })
    const run = await analyzePendingConversations(env, { fetchImpl: globalThis.fetch })
    expect(run).toMatchObject({ analyzed: 1, errors: 3, problem: expect.stringContaining('tidak menjawab') })
    // Each failure is tried twice.
    expect(prompts).toHaveLength(7)
  })
})

it('moves the answers of an older installation to the new count once (sapabot_0009_ai_usage)', async () => {
  await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), (_, { storage }) => {
    const { sql } = storage
    sql.exec('DROP TABLE sb_ai_usage')
    for (const column of ['lesson_checked_at', 'grade_failed_at']) sql.exec(`ALTER TABLE sb_conversations DROP COLUMN ${column}`)
    sql.exec('ALTER TABLE sb_conversation_insights DROP COLUMN draft_failed')
    sql.exec('CREATE INDEX idx_sb_msg_cost ON sb_messages(created_at, cost_usd) WHERE cost_usd > 0')
    sql.exec("DELETE FROM _migrations WHERE name = 'sapabot_0009_ai_usage'")
    sql.exec("INSERT INTO sb_conversations (id, channel, channel_user_id, started_at, last_message_at) VALUES ('c', 'telegram', '1', 1, 1)")
    const message = (id: string, at: number, model: string | null, tokens: number | null, usd: number) =>
      sql.exec("INSERT INTO sb_messages (id, conversation_id, role, content, model_used, input_tokens, cost_usd, created_at) VALUES (?, 'c', 'assistant', 'x', ?, ?, ?, ?)", id, model, tokens, usd, at)
    const now = Date.now()
    message('m1', now, 'gpt-4o', 100, 0.5)
    message('m2', now, 'gpt-4o', 100, 0.25)
    message('m3', now, 'free', 100, 0)
    message('fixed', now, null, null, 0)
    message('failed', now, 'gpt-4o', 0, 0)
    message('old', now - 100 * DAY, 'gpt-4o', 100, 9)
    applyMigrations(storage)
    applyMigrations(storage)
    expect(sql.exec('SELECT purpose, model, calls, input_tokens, cost_usd FROM sb_ai_usage ORDER BY cost_usd DESC').toArray()).toEqual([
      { purpose: 'answer', model: 'gpt-4o', calls: 2, input_tokens: 200, cost_usd: 0.75 },
      { purpose: 'answer', model: 'free', calls: 1, input_tokens: 100, cost_usd: 0 },
    ])
    expect(monthAiCostUsd(sql)).toBe(0.75)
    expect(sql.exec('SELECT count(*) AS n FROM sb_messages').one().n).toBe(6)
  })
})
