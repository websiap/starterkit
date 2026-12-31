// Uji Bot answers as the agent does, searches included, and leaves nothing behind but the costs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env, runDurableObjectAlarm } from 'cloudflare:test'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { PlaygroundResult } from './contract'
import { MAX_TOOL_ROUNDS } from './agent/turn'
import { ALL_TOOL_NAMES } from './agent/tools'
import { inDatabase, saveTelegram, TELEGRAM_SECRET } from './testing'

interface AiRequest { messages: { role: string; content: string | null }[]; tools?: { function: { name: string } }[] }
type Reply = string | { tool: string; args?: Record<string, unknown> }[] | Response
/** gpt-6-luna: 0.10 USD for a million tokens that go in. */
const usage = { prompt_tokens: 1_000_000, completion_tokens: 0 }
const COST = 0.1

let cookie = '', staff = ''
let asked: AiRequest[] = []
let elsewhere: string[] = []
let ai: (request: AiRequest) => Reply
beforeEach(async () => {
  asked = []
  elsewhere = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    if (!String(url).startsWith('https://api.openai.com/')) { elsewhere.push(String(url)); return Response.json({ ok: true, result: {} }) }
    const request = JSON.parse(String(init?.body)) as AiRequest
    asked.push(request)
    const reply = ai(request)
    if (reply instanceof Response) return reply
    const message = typeof reply === 'string' ? { content: reply }
      : { content: null, tool_calls: reply.map(({ tool, args }, i) => ({ id: `t${i}`, type: 'function', function: { name: tool, arguments: JSON.stringify(args ?? {}) } })) }
    return Response.json({ choices: [{ message }], usage })
  })
  cookie = (await bootstrapAdmin()).cookie
  staff = await accountSession(cookie)
  await save({ 'sapabot.aiProvider': 'openai', 'sapabot.aiApiKey': 'sk-test' })
  const db = database(env)
  await call('/api/sapabot/kb', { method: 'POST', cookie, body: { title: 'Pengiriman', content: 'Ongkos kirim ke Bandung Rp12.000.' } })
  await call('/api/sapabot/catalog', { method: 'POST', cookie, body: { name: 'Bolu pandan', sku: 'BLP-01', price: 45000, description: 'Loyang bulat' } })
  expect([(await db.sapabotListKbDocs()).length, (await db.sapabotSearchCatalog('bolu', 5)).length]).toEqual([1, 1])
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

const save = async (changes: Record<string, unknown>) =>
  expect((await call('/api/admin/sapabot/agent/settings', { method: 'PUT', cookie, body: { changes } })).status).toBe(200)
const ask = (text = 'Halo', as = cookie) => call('/api/sapabot/playground', { method: 'POST', cookie: as, body: { messages: [{ role: 'user', content: text }] } })
const result = async (response: Promise<Response>) => (await response).json<PlaygroundResult>()
/** First the tools, then what the last of them told. */
const thenTell = (...tools: { tool: string; args?: Record<string, unknown> }[]) => (request: AiRequest): Reply =>
  request.messages.at(-1)!.role === 'tool' ? `Info: ${request.messages.at(-1)!.content}` : tools
const outputs = (request: AiRequest) => request.messages.filter(message => message.role === 'tool').map(message => JSON.parse(message.content!))
/** Every row of every table, but the count of what the AI cost. */
const everything = () => inDatabase(({ sql }) => Object.fromEntries(sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT IN ('sb_ai_usage', 'auth_sessions')").toArray()
  .map(({ name }) => [name, JSON.stringify(sql.exec(`SELECT * FROM "${name}"`).toArray())])))

describe('Uji Bot', () => {
  it('answers from the knowledge base and the catalog, and counts and shows each request', async () => {
    ai = thenTell({ tool: 'searchKb', args: { query: 'ongkos kirim Bandung' } }, { tool: 'catalogQuery', args: { query: 'bolu' } })
    const before = await everything()
    const answer = await result(ask('Berapa ongkir ke Bandung?'))
    const [kb, catalog] = outputs(asked[1]!)
    expect(kb.hits[0]).toMatchObject({ title: 'Pengiriman', content: expect.stringContaining('Rp12.000') })
    expect(catalog.matches).toEqual([expect.objectContaining({ name: 'Bolu pandan', price: 45000 })])
    expect(answer).toMatchObject({ reply: expect.stringContaining('Bolu pandan'), instead: [], usage: { input: 2_000_000 }, modelId: 'gpt-6-luna' })
    expect(answer.costUsd).toBeCloseTo(2 * COST)
    expect(await everything()).toEqual(before)
    const costs = await (await call('/api/admin/sapabot/costs', { cookie })).json<{ monthSpentUsd: number; byPurpose: { purpose: string; calls: number }[] }>()
    expect(costs.byPurpose).toMatchObject([{ purpose: 'playground', calls: 2 }])
    expect(costs.monthSpentUsd).toBeCloseTo(answer.costUsd)
  })

  it('does none of the rest, and says what a customer would have got', async () => {
    await saveTelegram()
    await call('/api/admin/settings/sapabot-calcom', { method: 'PUT', cookie, body: { changes: { 'sapabot.calcomApiKey': 'cal-test', 'sapabot.calcomEventTypeId': '7' } } })
    elsewhere = []
    const before = await everything()
    ai = thenTell(
      { tool: 'handoffHuman', args: { reason: 'Komplain', summary: 'Kue rusak', category: 'complaint' } },
      { tool: 'captureLead', args: { name: 'Rani', contact: '0812', intent: 'Bolu' } },
      { tool: 'scheduleAppointment', args: { date: 'besok' } },
      { tool: 'scheduleAppointment', args: { startTime: '2027-01-04T10:00:00Z', attendeeName: 'Rani', attendeeEmail: 'rani@example.com' } },
      { tool: 'pauseBot', args: { minutes: 30 } },
      { tool: 'snoozeUser' },
      { tool: 'handoffHuman', args: { reason: 'Lagi', summary: 'Lagi' } },
    )
    const answer = await result(ask('Kue saya rusak!'))
    expect(answer.instead).toEqual([
      'tiket dibuat dan Pemilik diberi tahu', 'prospek dicatat', 'jadwal kosong dicek', 'janji temu dibuat',
      'bot berhenti membalas pelanggan ini selama 30 menit', 'balasan ditunda 60 menit',
    ])
    expect(await everything()).toEqual(before)
    expect(elsewhere).toEqual([])
    // The AI is not left with an hour to make up.
    expect(outputs(asked[1]!)[2]).toMatchObject({ error: 'calendar_not_opened_in_test' })
  })

  it('offers what is switched on, as the agent does, and refuses the rest even when the AI asks for it', async () => {
    for (const tool of ['searchKb', 'handoffHuman']) await call('/api/sapabot/agent/tools/toggle', { method: 'POST', cookie, body: { tool } })
    ai = thenTell({ tool: 'searchKb', args: { query: 'ongkos kirim' } }, { tool: 'handoffHuman', args: { reason: 'x', summary: 'x' } }, { tool: 'hapusSemua' })
    const answer = await result(ask())
    expect(asked[0]!.tools!.map(tool => tool.function.name)).toEqual(ALL_TOOL_NAMES.filter(name => name !== 'searchKb' && name !== 'handoffHuman'))
    expect(asked[0]!.messages[0]!.content).not.toContain('searchKb')
    expect(outputs(asked[1]!)).toEqual(['searchKb', 'handoffHuman', 'hapusSemua'].map(name => ({ error: `Tool tidak tersedia: ${name}` })))
    expect(answer.instead).toEqual([])

    // The same for a customer.
    await saveTelegram()
    asked = []
    await call('/api/webhooks/telegram', {
      method: 'POST', headers: { 'x-telegram-bot-api-secret-token': TELEGRAM_SECRET },
      body: { update_id: 1, message: { chat: { id: 'tool-off', type: 'private' }, from: { first_name: 'Rani' }, text: 'Halo' } },
    })
    await runDurableObjectAlarm(env.AGENT.get(env.AGENT.idFromName('telegram:tool-off')))
    expect(outputs(asked[1]!)).toHaveLength(3)
    expect(await inDatabase(({ sql }) => sql.exec('SELECT count(*) AS n FROM sb_tickets').one().n)).toBe(0)
  })

  it('uses the rules the bot learned, as the agent does', async () => {
    await database(env).sapabotSaveLessons(['Sebut jam buka.'])
    ai = () => 'Halo'
    await ask()
    expect(asked[0]!.messages[0]!.content).toContain('- Sebut jam buka.')
  })

  it('stops after as many rounds as the agent, and counts them all; a failure on the way is counted too', async () => {
    ai = () => [{ tool: 'catalogQuery', args: { query: 'bolu' } }]
    const answer = await result(ask())
    expect(asked).toHaveLength(MAX_TOOL_ROUNDS)
    expect(answer.reply).toContain('belum bisa memproses')
    expect(answer.noAnswer).toBe('rounds')
    expect(answer.costUsd).toBeCloseTo(MAX_TOOL_ROUNDS * COST)

    asked = []
    ai = () => asked.length === 1 ? [{ tool: 'catalogQuery', args: { query: 'bolu' } }] : new Response('', { status: 503 })
    expect((await ask()).status).toBe(502)
    const { monthSpentUsd } = await (await call('/api/admin/sapabot/costs', { cookie })).json<{ monthSpentUsd: number }>()
    expect(monthSpentUsd).toBeCloseTo((MAX_TOOL_ROUNDS + 1) * COST)
  }, 15_000)

  it('tells the caller when the AI returned no text, and still counts the tokens', async () => {
    ai = () => Response.json({ choices: [{ message: { content: null }, finish_reason: 'length' }], usage: { prompt_tokens: 1_000_000, completion_tokens: 0 } })
    const answer = await result(ask())
    expect(answer.reply).toContain('belum bisa memproses')
    expect(answer.noAnswer).toBe('empty')
    expect(answer.usage).toMatchObject({ input: 1_000_000 })
    expect(answer.costUsd).toBeCloseTo(COST)
  })

  it('asks nothing once the limit stops the AI', async () => {
    await save({ 'sapabot.aiMonthlyBudgetUsd': 0.1, 'sapabot.aiOverBudget': 'stop' })
    ai = thenTell({ tool: 'catalogQuery', args: { query: 'bolu' } })
    expect((await ask()).status).toBe(200)
    asked = []
    expect((await ask()).status).toBe(400)
    expect(asked).toEqual([])
  })

  it('shows the Tim CS the answer and the words, not the model, the prompt, or what the tools gave', async () => {
    ai = request => request.messages.at(-1)!.role === 'tool' ? 'Ongkirnya Rp12.000.' : [{ tool: 'searchKb', args: { query: 'ongkos kirim' } }, { tool: 'captureLead', args: { intent: 'x' } }]
    const answer = await result(ask('Ongkir?', staff))
    expect(Object.keys(answer).sort()).toEqual(['costUsd', 'downgradedByBudget', 'failedOver', 'instead', 'ms', 'reply', 'tier', 'usage'])
    expect(answer).toMatchObject({ reply: 'Ongkirnya Rp12.000.', instead: ['prospek dicatat'] })
  })
})
