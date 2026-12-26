import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AiUsageReport, Board, Collection, Product, TestEvent } from '@/features/feedback/contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// "Uji asisten" (PLAN, "Phase 5d"): an admin's test answer against a fake OpenAI-compatible provider, as agent.test.ts
// does it. It must use the draft settings, trace each tool, record its tokens apart, and store nothing else.
const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))

const BASE = 'https://fake-ai.test/v1'
type Reply = { text?: string; tools?: { name: string; args: Record<string, unknown> }[]; status?: number }
type Request = { model: string; messages: { role: string; content: string | null }[] }

function provider(...replies: Reply[]) {
  const requests: Request[] = []
  const original = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (!url.startsWith(BASE)) return original(input, init)
    requests.push(JSON.parse(String(init?.body)) as Request)
    const reply = replies[Math.min(requests.length - 1, replies.length - 1)]!
    if (reply.status) return new Response('{"error":{"message":"boom"}}', { status: reply.status })
    const chunks: unknown[] = []
    if (reply.text) chunks.push({ choices: [{ delta: { content: reply.text } }] })
    reply.tools?.forEach((tool, index) => chunks.push({ choices: [{ delta: { tool_calls: [{ index, id: `call_${requests.length}_${index}`, type: 'function', function: { name: tool.name, arguments: JSON.stringify(tool.args) } }] } }] }))
    chunks.push({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } })
    return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
  })
  return requests
}

afterEach(() => { vi.restoreAllMocks() })

async function setup({ ai = false } = {}) {
  const { cookie } = await bootstrapAdmin()
  const product = await (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Kasir Belugro', slug: 'kasir-belugro' } })).json<Product>()
  await call('/api/admin/settings/feedback-ai', { method: 'PUT', cookie, body: { changes: { 'feedback.aiBaseUrl': BASE, 'feedback.aiApiKey': 'sk-test-0123456789', 'feedback.aiModel': 'fake-1' } } })
  await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body: { aiEnabled: ai } })
  const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie })).json<Board[]>()
  const collection = (await (await call(`/api/feedback/help?productId=${product.id}`, { cookie })).json<{ collections: Collection[] }>()).collections[0]!
  const article = (await (await call('/api/feedback/help/articles', { method: 'POST', cookie, body: { productId: product.id, collectionId: collection.id,
    title: 'Mencetak struk', summary: '', body: 'Sambungkan printer lewat Bluetooth di menu Perangkat.', status: 'published', aiAllowed: true } })).json<{ id: number }>()).id
  const post = (await (await call('/api/feedback/v/kasir-belugro/posts', { method: 'POST', headers: { 'X-Feedback-Visitor': 'v'.repeat(43) },
    body: { boardId: boards[0]!.id, title: 'Struk via WhatsApp', body: 'Kirim struk ke WhatsApp pelanggan.' } })).json<{ id: number }>()).id
  return { cookie, product, boards, article, post }
}

const DRAFT = { assistantName: 'Kasi', model: '', instructions: 'Sapa dengan Kak.' }
async function test(cookie: string, productId: number, body: unknown) {
  const response = await call(`/api/admin/feedback/products/${productId}/ai-test`, { method: 'POST', cookie, body })
  const events = response.headers.get('content-type')?.startsWith('text/event-stream')
    ? (await response.text()).split('\n\n').filter(part => part.startsWith('data: ')).map(part => JSON.parse(part.slice(6)) as TestEvent)
    : null
  return { response, events }
}

const counts = () => sql(db => db.exec<Record<string, number>>(`SELECT (SELECT count(*) FROM fb_posts) AS posts, (SELECT count(*) FROM fb_votes) AS votes,
  (SELECT count(*) FROM fb_comments) AS comments, (SELECT count(*) FROM fb_conversations) AS conversations, (SELECT count(*) FROM fb_agent_runs) AS runs`).one())

describe('Uji asisten', () => {
  it('answers with the draft, traces each tool, simulates writes, and records only its tokens', async () => {
    const { cookie, product, boards, article, post } = await setup()
    const before = await counts()
    const requests = provider(
      { tools: [{ name: 'search_help', args: { queries: ['printer struk'] } }, { name: 'search_feedback', args: { query: 'struk whatsapp' } }] },
      { tools: [{ name: 'read_article', args: { id: article } }] },
      { tools: [{ name: 'create_feedback', args: { board_id: boards[0]!.id, title: 'Struk lewat email', body: 'Kirim struk ke email.' } },
        { name: 'vote_feedback', args: { post_id: post } }, { name: 'comment_feedback', args: { post_id: post, body: 'Untuk pelanggan grosir.' } },
        { name: 'cite_sources', args: { ids: [article] } }] },
      { text: 'Kak, sambungkan printer lewat Bluetooth.' },
    )
    const messages = [{ role: 'visitor', body: 'Halo' }, { role: 'ai', body: 'Halo Kak.', posts: [{ post_id: post, title: 'Struk via WhatsApp', action: 'voted' }] },
      { role: 'visitor', body: 'Printer struk saya tidak nyambung' }]
    const { response, events } = await test(cookie, product.id, { messages, draft: DRAFT })
    expect(response.status).toBe(200)

    // The draft (not saved) and the history reach the model; the product's AI is off and the test still runs.
    const system = requests[0]!.messages[0]!.content!
    expect(system).toContain('You are Kasi')
    expect(system).toContain('Sapa dengan Kak.')
    expect(requests[0]!.model).toBe('fake-1')
    expect(requests[0]!.messages.find(message => message.role === 'assistant')!.content).toContain(`[Recorded in this reply: post ${post} "Struk via WhatsApp" (voted)]`)

    const steps = events!.flatMap(event => event.t === 'trace' ? [event.step] : [])
    expect(steps.map(step => step.tool)).toEqual(['search_help', 'search_feedback', 'read_article', 'create_feedback', 'vote_feedback', 'comment_feedback', 'cite_sources'])
    expect(steps[0]).toMatchObject({ args: { queries: ['printer struk'] }, semantic: false, hits: [{ kind: 'article', id: article, title: 'Mencetak struk', via: ['keyword'] }] })
    expect(steps[1]!.posts).toEqual([expect.objectContaining({ post_id: post, title: 'Struk via WhatsApp' })])
    expect(steps[2]!.title).toBe('Mencetak struk')

    const cards = events!.flatMap(event => event.t === 'card' ? [event.card] : [])
    expect(cards).toEqual([
      expect.objectContaining({ type: 'post', post_id: 0, title: 'Struk lewat email', action: 'created' }),
      expect.objectContaining({ type: 'post', post_id: post, action: 'voted' }),
      expect.objectContaining({ type: 'source', article_id: article }),
    ])
    expect(events!.filter(event => event.t === 'delta').map(event => event.t === 'delta' && event.text).join('')).toBe('Kak, sambungkan printer lewat Bluetooth.')
    expect(events!.find(event => event.t === 'usage')).toMatchObject({ model: 'fake-1', input: 400, output: 40, rounds: 4 })
    expect(events!.at(-1)).toEqual({ t: 'done' })

    expect(await counts()).toEqual(before)
    expect(await sql(db => db.exec('SELECT product_id, model, tokens_in, tokens_out FROM fb_ai_tests').toArray())).toEqual([{ product_id: product.id, model: 'fake-1', tokens_in: 400, tokens_out: 40 }])
    const report = (await (await call('/api/admin/feedback/ai?days=7', { cookie })).json<{ report: AiUsageReport }>()).report
    expect(report.tests).toEqual([{ product_id: product.id, model: 'fake-1', turns: 1, tokens_in: 400, tokens_out: 40 }])
    expect(report.rows).toEqual([])
    expect(report.limits.find(row => row.product_id === product.id)!.last_24h).toBe(0)
  })

  it('shows a hand-off and a model failure without touching the Inbox, and refuses a missing post', async () => {
    const { cookie, product } = await setup({ ai: true })
    provider(
      { tools: [{ name: 'vote_feedback', args: { post_id: 999 } }] },
      { tools: [{ name: 'handoff_to_human', args: { reason: 'Minta orang', rule_id: null, customer_notice: 'Tim kami akan membalas.' } }] },
    )
    const { events } = await test(cookie, product.id, { messages: [{ role: 'visitor', body: 'Mau bicara dengan orang' }], draft: { ...DRAFT, model: 'fake-2' } })
    expect(events!.flatMap(event => event.t === 'trace' ? [event.step] : [])).toEqual([
      expect.objectContaining({ tool: 'vote_feedback', error: 'Post not found.' }),
      expect.objectContaining({ tool: 'handoff_to_human', args: expect.objectContaining({ reason: 'Minta orang' }) }),
    ])
    expect(events!.some(event => event.t === 'handoff')).toBe(true)
    expect(events!.find(event => event.t === 'usage')).toMatchObject({ model: 'fake-2' })
    expect((await counts()).conversations).toBe(0)

    provider({ status: 500 })
    const failed = await test(cookie, product.id, { messages: [{ role: 'visitor', body: 'Halo' }], draft: DRAFT })
    expect(failed.events!.find(event => event.t === 'error')).toMatchObject({ text: expect.stringContaining('Model gagal menjawab') })
    expect(failed.events!.at(-1)).toEqual({ t: 'done' })
  })

  it('is for admins, checks its input, and needs a provider', async () => {
    const { cookie, product } = await setup()
    const body = { messages: [{ role: 'visitor', body: 'Halo' }], draft: DRAFT }
    const member = await accountSession(cookie, 'alice')
    expect((await test(member, product.id, body)).response.status).toBe(403)
    expect((await test(cookie, 999, body)).response.status).toBe(404)
    const bad = await test(cookie, product.id, { messages: [{ role: 'ai', body: 'Halo' }], draft: { ...DRAFT, assistantName: '' } })
    expect(bad.response.status).toBe(400)
    expect(Object.keys((await bad.response.json<{ errors: Record<string, string> }>()).errors).sort()).toEqual(['assistantName', 'messages'])
    await call('/api/admin/settings/feedback-ai', { method: 'PUT', cookie, body: { changes: { 'feedback.aiModel': '' } } })
    expect((await test(cookie, product.id, body)).response.status).toBe(400)
  })
})
