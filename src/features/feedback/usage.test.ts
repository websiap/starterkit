import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { usageCost, type AiPrice, type AiUsageReport, type Product, type VisitorThread } from '@/features/feedback/contract'
import { aiUsageReport } from '@/features/feedback/turns'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// The AI usage page: the report over `fb_agent_runs` (written here directly: what a turn records is tested in
// agent.test.ts) and the model prices.
const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))
const HOUR = 60 * 60 * 1000
const NOW = Date.UTC(2026, 11, 4, 10, 0) // 17.00 WIB
let tokens = 0
const token = () => `u${String(++tokens).padStart(4, '0')}`.padEnd(43, 'x')

async function setup() {
  const { cookie } = await bootstrapAdmin()
  const create = async (name: string, slug: string) => (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name, slug } })).json<Product>()
  const a = await create('Kasir Belugro', 'kasir-belugro')
  const b = await create('Tumpiru', 'tumpiru')
  const conversation = async (slug: string) => {
    const response = await call(`/api/feedback/v/${slug}/conversations`, { method: 'POST', body: { body: 'Halo', clientId: `usage-${tokens}-abcdef` }, headers: { 'X-Feedback-Visitor': token() } })
    return (await response.json<{ thread: VisitorThread } | VisitorThread>() as VisitorThread).conversation.id
  }
  return { cookie, a, b, conversations: { a: await conversation('kasir-belugro'), b: await conversation('tumpiru') } }
}

type Run = { product: number; conversation: number; at: number; model?: string; status?: string; handoff?: 0 | 1; tokensIn?: number; tokensOut?: number }
const addRuns = (runs: Run[]) => sql(db => {
  for (const run of runs) {
    db.exec(`INSERT INTO fb_agent_runs (product_id, conversation_id, status, started_at, ended_at, model, tokens_in, tokens_out, handoff)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, run.product, run.conversation, run.status ?? 'done', run.at, run.at + 1000, run.model ?? 'm1',
    run.tokensIn ?? 0, run.tokensOut ?? 0, run.handoff ?? 0)
  }
})
const report = (days: 7 | 30 | 90, offset: number) => runInDurableObject(main(), (_, state) => aiUsageReport(state.storage.sql, days, offset, NOW))

describe('AI usage report', () => {
  it('groups turns by local day, product, and model, with the previous period and the last 24 hours', async () => {
    const { a, b, conversations } = await setup()
    await addRuns([
      { product: a.id, conversation: conversations.a, at: NOW - HOUR, tokensIn: 1000, tokensOut: 200 },
      { product: a.id, conversation: conversations.a, at: Date.UTC(2026, 11, 3, 20, 0), handoff: 1, tokensIn: 500, tokensOut: 100 },
      { product: a.id, conversation: conversations.a, at: NOW - 40 * 24 * HOUR, status: 'failed', model: '' },
      { product: a.id, conversation: conversations.a, at: NOW - 70 * 24 * HOUR },
      { product: b.id, conversation: conversations.b, at: NOW - 2 * HOUR, model: 'm2', tokensIn: 10, tokensOut: 5 },
    ])
    const wib = await report(30, -420)
    expect(wib).toMatchObject({ days: 30, from: '2026-11-05', to: '2026-12-04', models: ['m1', 'm2'], prices: [] })
    expect(wib.rows).toEqual([
      { day: '2026-10-25', product_id: a.id, model: '', turns: 1, answered: 0, handoffs: 0, failures: 1, tokens_in: 0, tokens_out: 0 },
      { day: '2026-12-04', product_id: a.id, model: 'm1', turns: 2, answered: 1, handoffs: 1, failures: 0, tokens_in: 1500, tokens_out: 300 },
      { day: '2026-12-04', product_id: b.id, model: 'm2', turns: 1, answered: 1, handoffs: 0, failures: 0, tokens_in: 10, tokens_out: 5 },
    ])
    expect(wib.limits).toEqual([{ product_id: a.id, last_24h: 2, limit: 1000 }, { product_id: b.id, last_24h: 1, limit: 1000 }])

    const utc = await report(7, 0)
    expect(utc).toMatchObject({ from: '2026-11-28', to: '2026-12-04' })
    expect(utc.rows.map(row => [row.day, row.product_id, row.turns])).toEqual([['2026-12-03', a.id, 1], ['2026-12-04', a.id, 1], ['2026-12-04', b.id, 1]])
  })

  it('answers the provider state and the report to admins, for a valid period and time zone', async () => {
    const { cookie } = await setup()
    const answer = await (await call('/api/admin/feedback/ai?days=7&offset=-420', { cookie })).json<{ keySet: boolean; report: AiUsageReport }>()
    expect(answer).toMatchObject({ keySet: false, report: { days: 7, rows: [] } })
    expect((await call('/api/admin/feedback/ai?days=10', { cookie })).status).toBe(400)
    expect((await call('/api/admin/feedback/ai?days=30&offset=9999', { cookie })).status).toBe(400)
    expect((await call('/api/admin/feedback/ai', { cookie: await accountSession(cookie, 'alice') })).status).toBe(403)
  })
})

describe('model prices', () => {
  it('sets, replaces, and deletes a price; checks the input; admins only', async () => {
    const { cookie } = await setup()
    const put = (body: unknown, as = cookie) => call('/api/admin/feedback/ai/prices', { method: 'PUT', cookie: as, body })
    expect(await (await put({ model: 'm1', inputPerM: 0.5, outputPerM: 1.5 })).json()).toMatchObject({ model: 'm1', input_per_m: 0.5, output_per_m: 1.5 })
    expect(await (await put({ model: 'm1', inputPerM: 0.25, outputPerM: 1 })).json()).toMatchObject({ input_per_m: 0.25, output_per_m: 1 })
    expect((await put({ model: '', inputPerM: 1, outputPerM: 1 })).status).toBe(400)
    expect(await (await put({ model: 'm2', inputPerM: -1, outputPerM: null })).json()).toMatchObject({ errors: { inputPerM: 'Harga input harus angka 0 sampai 1000.', outputPerM: 'Harga output harus angka 0 sampai 1000.' } })
    expect((await put({ model: 'm2', inputPerM: 1, outputPerM: 1 }, await accountSession(cookie, 'alice'))).status).toBe(403)

    const priced = await report(30, 0)
    expect(priced.prices).toMatchObject([{ model: 'm1', input_per_m: 0.25, output_per_m: 1 }])
    expect(priced.models).toEqual(['m1'])
    expect((await call('/api/admin/feedback/ai/prices?model=m1', { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call('/api/admin/feedback/ai/prices?model=m1', { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('estimates cost per model and leaves out a model without a price', () => {
    const prices: AiPrice[] = [{ model: 'm1', input_per_m: 0.5, output_per_m: 2, updated_at: 0 }]
    expect(usageCost([{ model: 'm1', tokens_in: 2_000_000, tokens_out: 500_000 }, { model: 'm2', tokens_in: 9_000_000, tokens_out: 9 }], prices)).toBe(2)
  })
})
