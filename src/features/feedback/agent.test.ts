import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AI_FAILED, AI_LIMIT, HANDED_OFF, type AgentEvent, type Board, type Collection, type InboxThread, type Message, type Product, type Rule,
  type VisitorThread } from '@/features/feedback/contract'
import { visitorTokenHash } from '@/features/feedback/http'
import { startConversation } from '@/features/feedback/inbox'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The AI agent against a fake OpenAI-compatible provider: `globalThis.fetch` answers the provider's URL from a script
// of replies, one per model call; other requests pass through.
const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))

const BASE = 'https://fake-ai.test/v1'
let tokens = 0
const token = () => `a${String(++tokens).padStart(4, '0')}`.padEnd(43, 'z')
let clients = 0
const clientId = () => `agent-${++clients}-abcdef`

type Reply = { text?: string; tools?: { name: string; args: Record<string, unknown> }[]; status?: number; wait?: Promise<void> }
type Request = { model: string; messages: { role: string; content: string | null }[]; tools?: unknown[] }

/** Answers model calls from `replies` in order (the last one repeats) and records each request. */
function provider(...replies: Reply[]) {
  const requests: Request[] = []
  const original = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (!url.startsWith(BASE)) return original(input, init)
    const body = JSON.parse(String(init?.body)) as Request
    requests.push(body)
    const reply = replies[Math.min(requests.length - 1, replies.length - 1)]!
    if (reply.wait) await reply.wait
    if (reply.status) return new Response('{"error":{"message":"boom"}}', { status: reply.status })
    const chunks: unknown[] = []
    for (const piece of (reply.text ?? '').match(/.{1,12}/gs) ?? []) chunks.push({ choices: [{ delta: { content: piece } }] })
    reply.tools?.forEach((tool, index) => {
      const args = JSON.stringify(tool.args)
      chunks.push({ choices: [{ delta: { tool_calls: [{ index, id: `call_${requests.length}_${index}`, type: 'function', function: { name: tool.name, arguments: args.slice(0, 5) } }] } }] })
      chunks.push({ choices: [{ delta: { tool_calls: [{ index, function: { arguments: args.slice(5) } }] } }] })
    })
    chunks.push({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } })
    const text = chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n'
    return new Response(text, { headers: { 'Content-Type': 'text/event-stream' } })
  })
  return requests
}

afterEach(() => { vi.restoreAllMocks() })

async function setup({ ai = true }: { ai?: boolean } = {}) {
  const { cookie, user } = await bootstrapAdmin()
  const product = await (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Kasir Belugro', slug: 'kasir-belugro' } })).json<Product>()
  const saved = await call('/api/admin/settings/feedback-ai', { method: 'PUT', cookie, body: { changes: { 'feedback.aiBaseUrl': BASE, 'feedback.aiApiKey': 'sk-test-0123456789', 'feedback.aiModel': 'fake-1' } } })
  expect(saved.status).toBe(200)
  expect((await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body: { aiEnabled: ai } })).status).toBe(200)
  const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie })).json<Board[]>()
  return { cookie, user, product, boards }
}

const visitor = (visitorToken: string, path: string, options: { method?: string; body?: unknown } = {}) =>
  call(`/api/feedback/v/kasir-belugro${path}`, { ...options, headers: { 'X-Feedback-Visitor': visitorToken } })

const events = (text: string) => text.split('\n\n').filter(part => part.startsWith('data: ')).map(part => JSON.parse(part.slice(6)) as AgentEvent)

/** Starts a conversation; with the AI on, reads the whole event stream. */
async function start(visitorToken: string, body: string) {
  const response = await visitor(visitorToken, '/conversations', { method: 'POST', body: { body, clientId: clientId() } })
  return { response, events: response.headers.get('content-type')?.startsWith('text/event-stream') ? events(await response.text()) : null }
}

const thread = async (visitorToken: string, id: number) => (await visitor(visitorToken, `/conversations/${id}`)).json<VisitorThread>()
const threadOf = (list: AgentEvent[]) => (list[0] as Extract<AgentEvent, { t: 'thread' }>).thread
const runs = () => sql(db => db.exec<{ id: number; status: string; tokens_in: number; handoff: number; error: string | null }>('SELECT id, status, tokens_in, handoff, error FROM fb_agent_runs ORDER BY id').toArray())

describe('AI turns', () => {
  it('answers from the help center with a source card, streaming status and text', async () => {
    const { cookie, product } = await setup()
    const center = await (await call(`/api/feedback/help?productId=${product.id}`, { cookie })).json<{ collections: Collection[] }>()
    const article = await (await call('/api/feedback/help/articles', { method: 'POST', cookie, body: { productId: product.id, collectionId: center.collections[0]!.id,
      title: 'Menghubungkan printer struk', summary: 'Printer USB dan Bluetooth.', body: 'Buka Pengaturan > Printer lalu tekan Cari.', status: 'published', aiAllowed: true } })).json<{ id: number; slug: string }>()
    const requests = provider(
      { tools: [{ name: 'search_help', args: { queries: ['printer'] } }] },
      { tools: [{ name: 'read_article', args: { id: article.id } }] },
      { tools: [{ name: 'cite_sources', args: { ids: [article.id, 999] } }] },
      { text: 'Buka Pengaturan > Printer, lalu tekan Cari.' },
    )
    const visitorToken = token()
    const { response, events: list } = await start(visitorToken, 'Printer saya tidak terdeteksi')
    expect(response.status).toBe(200)
    expect(list!.map(event => event.t)).toEqual(['thread', 'status', 'status', 'delta', 'delta', 'delta', 'delta', 'card', 'done'])
    expect(threadOf(list!).conversation.status).toBe('ai')
    expect(list).toContainEqual({ t: 'card', card: { type: 'source', article_id: article.id, slug: article.slug, title: 'Menghubungkan printer struk' } })
    expect(requests[0]!.model).toBe('fake-1')
    expect(requests[0]!.messages[0]!.content).toContain('Kasir Belugro')
    expect(JSON.stringify(requests[1]!.messages)).toContain('Buka Pengaturan')

    const saved = await thread(visitorToken, threadOf(list!).conversation.id)
    const answer = saved.messages.at(-1)!
    expect(answer).toMatchObject({ role: 'ai', body: 'Buka Pengaturan > Printer, lalu tekan Cari.' })
    expect(answer.cards).toEqual([{ type: 'source', article_id: article.id, slug: article.slug, title: 'Menghubungkan printer struk' }])
    expect(await runs()).toMatchObject([{ status: 'done', tokens_in: 400, handoff: 0 }])
    expect(await sql(db => db.exec('SELECT COUNT(*) AS n FROM fb_jobs').one().n)).toBe(0)
  })

  it('answers from a website page with a page card, dropping pages it did not read', async () => {
    const { product } = await setup()
    const [page, unread] = await sql(db => {
      const site = db.exec<{ id: number }>("INSERT INTO fb_web_sites (product_id, url, host, created_at) VALUES (?, 'https://docs.kasir.test/', 'docs.kasir.test', 0) RETURNING id", product.id).one().id
      return ['harga', 'lain'].map(path => {
        const id = db.exec<{ id: number }>(`INSERT INTO fb_web_pages (site_id, product_id, url, title, hash, status, seen_crawl) VALUES (?, ?, ?, ?, 'h', 'done', 0) RETURNING id`,
          site, product.id, `https://docs.kasir.test/${path}`, path === 'harga' ? 'Harga' : 'Lain').one().id
        db.exec("INSERT INTO fb_chunks (product_id, source, source_id, heading, text, position) VALUES (?, 'web', ?, ?, ?, 1)", product.id, id,
          path === 'harga' ? 'Harga › Paket Pro' : 'Lain', path === 'harga' ? 'Paket Pro seharga 99 ribu per bulan.' : 'Halaman lain.')
        return id
      })
    })
    const requests = provider(
      { tools: [{ name: 'search_help', args: { queries: ['paket pro'] } }] },
      { tools: [{ name: 'read_page', args: { id: page } }] },
      { tools: [{ name: 'cite_sources', args: { page_ids: [page, unread] } }] },
      { text: 'Paket Pro 99 ribu per bulan.' },
    )
    const visitorToken = token()
    const { events: list } = await start(visitorToken, 'Berapa harga paket pro?')
    const card = { type: 'page', page_id: page, url: 'https://docs.kasir.test/harga', title: 'Harga' }
    expect(list).toContainEqual({ t: 'card', card })
    expect(JSON.stringify(requests[1]!.messages)).toContain(`\\"page_id\\":${page}`)
    expect(JSON.stringify(requests[2]!.messages)).toContain('99 ribu per bulan')
    expect((await thread(visitorToken, threadOf(list!).conversation.id)).messages.at(-1)!.cards).toEqual([card])
  })

  it('records a bug report once per turn and shows the post card', async () => {
    const { boards } = await setup()
    provider(
      { tools: [{ name: 'create_feedback', args: { board_id: boards[0]!.id, title: 'Struk terpotong', body: 'Baris terakhir hilang.' } }] },
      { tools: [{ name: 'create_feedback', args: { board_id: boards[0]!.id, title: 'Lagi', body: 'Dua kali.' } }] },
      { text: 'Sudah saya catat.' },
    )
    const visitorToken = token()
    const { events: list } = await start(visitorToken, 'Struk saya terpotong')
    const cards = list!.filter(event => event.t === 'card')
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ card: { type: 'post', title: 'Struk terpotong', action: 'created' } })
    const posts = await sql(db => db.exec<{ title: string; author_visitor_id: number | null }>('SELECT title, author_visitor_id FROM fb_posts').toArray())
    expect(posts).toHaveLength(1)
    expect(posts[0]!.author_visitor_id).not.toBeNull()
  })

  it('remembers what an earlier reply recorded: no second vote, and one card per post', async () => {
    const { boards } = await setup()
    const requests = provider(
      { tools: [{ name: 'create_feedback', args: { board_id: boards[0]!.id, title: 'Blog multi-penulis', body: 'Tiap penulis punya akun.' } }] },
      { text: 'Sudah saya catat.' },
      { tools: [{ name: 'vote_feedback', args: { post_id: 1 } }] },
      { text: 'Masukanmu sudah tercatat.' },
    )
    const visitorToken = token()
    const { events: first } = await start(visitorToken, 'Saya mau blog dengan beberapa penulis')
    const id = threadOf(first!).conversation.id
    const postId = (first!.find(event => event.t === 'card') as Extract<AgentEvent, { t: 'card' }>).card
    expect(postId).toMatchObject({ type: 'post', post_id: 1, action: 'created' })

    const second = events(await (await visitor(visitorToken, `/conversations/${id}/messages`, { method: 'POST', body: { body: 'Iya tolong dicatat', clientId: clientId() } })).text())
    // The earlier reply reaches the model with what it recorded; voting again changes nothing and shows no card.
    const history = requests[2]!.messages.find(message => message.role === 'assistant' && message.content?.startsWith('Sudah saya catat.'))
    expect(history?.content).toContain('[Recorded in this reply: post 1 "Blog multi-penulis" (created)]')
    const toolResult = requests[3]!.messages.filter(message => message.role === 'tool').at(-1)!.content!
    expect(JSON.parse(toolResult)).toMatchObject({ ok: true, note: expect.stringContaining('already voted') })
    expect(second.filter(event => event.t === 'card')).toEqual([])
    expect(await sql(db => db.exec<{ n: number }>('SELECT vote_count AS n FROM fb_posts WHERE id = 1').one().n)).toBe(1)

    // Another visitor's vote and comment on the same post in one turn: one card, its first action.
    provider(
      { tools: [{ name: 'vote_feedback', args: { post_id: 1 } }, { name: 'comment_feedback', args: { post_id: 1, body: 'Perlu peran editor juga.' } }] },
      { text: 'Dukunganmu sudah ditambahkan.' },
    )
    const { events: other } = await start(token(), 'Saya juga butuh blog multi-penulis, dengan peran editor')
    const cards = other!.filter(event => event.t === 'card')
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ card: { post_id: 1, action: 'voted' } })
    expect(await sql(db => db.exec<{ n: number }>('SELECT count(*) AS n FROM fb_comments WHERE post_id = 1').one().n)).toBe(1)
  })

  it('hands off when a support rule matches, with the rule on the conversation', async () => {
    const { cookie, product } = await setup()
    const rule = await (await call('/api/admin/feedback/rules', { method: 'POST', cookie, body: { productId: product.id, title: 'Refund', whenText: 'Pengguna minta refund', instruction: 'Teruskan ke tim.', enabled: true } })).json<Rule>()
    const requests = provider({ tools: [{ name: 'handoff_to_human', args: { reason: 'refund', rule_id: rule.id, customer_notice: 'Saya teruskan ke tim, ya.' } }] })
    const visitorToken = token()
    const { events: list } = await start(visitorToken, 'Saya mau refund')
    expect(requests[0]!.messages[0]!.content).toContain('Pengguna minta refund')
    expect(list!.map(event => event.t)).toEqual(['thread', 'status', 'delta', 'handoff', 'done'])
    const id = threadOf(list!).conversation.id
    const saved = await thread(visitorToken, id)
    expect(saved.conversation.status).toBe('open')
    expect(saved.messages.slice(-2).map(message => [message.role, message.body])).toEqual([['ai', 'Saya teruskan ke tim, ya.'], ['system', HANDED_OFF]])
    expect(await sql(db => db.exec('SELECT handoff_reason, handoff_rule_id FROM fb_conversations WHERE id = ?', id).one())).toEqual({ handoff_reason: 'refund', handoff_rule_id: rule.id })
    expect(await runs()).toMatchObject([{ status: 'done', handoff: 1 }])
    const staff = await (await call(`/api/feedback/conversations/${id}`, { cookie })).json<InboxThread>()
    expect(staff.status).toBe('open')
  })

  it('refuses a second message while the AI answers (409 busy), returns a retried message, and continues after the reader leaves', async () => {
    await setup()
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    provider({ text: 'Halo!' }, { text: 'Jawaban kedua.', wait })
    const visitorToken = token()
    const { events: list } = await start(visitorToken, 'Halo')
    const id = threadOf(list!).conversation.id

    const message = { body: 'Pertanyaan kedua', clientId: clientId() }
    const second = await visitor(visitorToken, `/conversations/${id}/messages`, { method: 'POST', body: message })
    expect(second.headers.get('content-type')).toContain('text/event-stream')
    await second.body!.cancel()
    const busy = await visitor(visitorToken, `/conversations/${id}/messages`, { method: 'POST', body: { body: 'Ketiga', clientId: clientId() } })
    expect(busy.status).toBe(409)
    expect(await busy.json()).toMatchObject({ code: 'busy' })
    const retry = await visitor(visitorToken, `/conversations/${id}/messages`, { method: 'POST', body: message })
    expect(retry.status).toBe(201)
    expect((await retry.json<Message>()).body).toBe('Pertanyaan kedua')
    expect((await visitor(visitorToken, `/conversations/${id}/handoff`, { method: 'POST' })).status).toBe(409)

    release()
    await vi.waitFor(async () => expect((await runs()).map(run => run.status)).toEqual(['done', 'done']), { timeout: 5000 })
    expect((await thread(visitorToken, id)).messages.at(-1)).toMatchObject({ role: 'ai', body: 'Jawaban kedua.' })
    expect(await (await visitor(visitorToken, `/conversations/${id}/handoff`, { method: 'POST' })).json()).toEqual({ status: 'open' })
    expect((await thread(visitorToken, id)).messages.at(-1)).toMatchObject({ role: 'system', body: HANDED_OFF })
  })

  it('lets staff take over: pending during a turn, the answer still saved, then the conversation is theirs', async () => {
    const { cookie } = await setup()
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    provider({ text: 'Sebentar…', wait })
    const visitorToken = token()
    const response = await visitor(visitorToken, '/conversations', { method: 'POST', body: { body: 'Tolong', clientId: clientId() } })
    const reader = response.body!.getReader()
    const first = events(new TextDecoder().decode((await reader.read()).value))
    const id = threadOf(first).conversation.id

    expect((await call(`/api/feedback/conversations/${id}/messages`, { method: 'POST', cookie, body: { body: 'Halo', clientId: clientId() } })).status).toBe(409)
    expect(await (await call(`/api/feedback/conversations/${id}/takeover`, { method: 'POST', cookie })).json()).toEqual({ pending: true })
    release()
    while (!(await reader.read()).done) { /* drain */ }
    const staff = await (await call(`/api/feedback/conversations/${id}`, { cookie })).json<InboxThread>()
    expect(staff.status).toBe('open')
    expect(staff.messages.map(message => message.role)).toEqual(['visitor', 'ai', 'note'])
    expect((await call(`/api/feedback/conversations/${id}/messages`, { method: 'POST', cookie, body: { body: 'Saya bantu.', clientId: clientId() } })).status).toBe(201)

    // A conversation without a running turn is taken over at once.
    provider({ text: 'Halo!' })
    const other = threadOf((await start(token(), 'Hai')).events!).conversation.id
    expect(await (await call(`/api/feedback/conversations/${other}/takeover`, { method: 'POST', cookie })).json()).toEqual({ pending: false })
  })

  it('goes to the team when the AI is off, fails, or reaches its limit', async () => {
    const { cookie, product } = await setup({ ai: false })
    provider({ text: 'tidak dipakai' })
    const off = await start(token(), 'Halo')
    expect(off.response.status).toBe(201)
    expect((await off.response.json<VisitorThread>()).conversation.status).toBe('open')

    await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body: { aiEnabled: true, settings: { aiMessagesPerVisitorDay: 1 } } })
    vi.restoreAllMocks()
    provider({ status: 500 })
    const visitorToken = token()
    const failed = await start(visitorToken, 'Halo')
    expect(failed.events!.map(event => event.t)).toEqual(['thread', 'error', 'handoff'])
    expect(failed.events).toContainEqual({ t: 'error', text: AI_FAILED })
    const id = threadOf(failed.events!).conversation.id
    const saved = await thread(visitorToken, id)
    expect(saved.conversation.status).toBe('open')
    expect(saved.messages.at(-1)).toMatchObject({ role: 'system', body: AI_FAILED })
    expect(await runs()).toMatchObject([{ status: 'failed' }])
    expect((await runs())[0]!.error).toContain('500')

    // Closed by staff, the visitor writes again: the AI would answer, but the visitor used their one turn today.
    await call(`/api/feedback/conversations/${id}/close`, { method: 'POST', cookie })
    const again = await visitor(visitorToken, `/conversations/${id}/messages`, { method: 'POST', body: { body: 'Lagi', clientId: clientId() } })
    expect(again.status).toBe(201)
    expect((await thread(visitorToken, id)).messages.at(-1)).toMatchObject({ role: 'system', body: AI_LIMIT })
  })

  it('fails a stuck turn after three minutes through the alarm', async () => {
    await setup()
    const productId = await sql(db => db.exec<{ id: number }>('SELECT id FROM fb_products').one().id)
    const tokenHash = (await visitorTokenHash(productId, token()))!
    // A run the agent never finishes, started four minutes ago, as if the agent object died.
    const { thread: started, runId } = await runInDurableObject(main(), (_, state) =>
      startConversation(state.storage, productId, tokenHash, { body: 'Halo', clientId: clientId(), pageUrl: null, pageTitle: null }, true, Date.now() - 4 * 60 * 1000) as { thread: VisitorThread; runId: number })
    expect(runId).toBeGreaterThan(0)
    await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
    expect(await runDurableObjectAlarm(main())).toBe(true)
    expect(await runs()).toMatchObject([{ status: 'failed' }])
    expect(await sql(db => db.exec('SELECT status FROM fb_conversations WHERE id = ?', started.conversation.id).one().status)).toBe('open')
  })
})

describe('rules', () => {
  it('creates, edits, and deletes up to 20 rules per product', async () => {
    const { cookie, product } = await setup()
    const body = { productId: product.id, title: 'Refund', whenText: 'Minta refund', instruction: 'Teruskan.', enabled: true }
    const created = await call('/api/admin/feedback/rules', { method: 'POST', cookie, body })
    expect(created.status).toBe(201)
    const rule = await created.json<Rule>()
    expect((await call('/api/admin/feedback/rules', { method: 'POST', cookie, body: { ...body, title: '' } })).status).toBe(400)
    const edited = await (await call(`/api/admin/feedback/rules/${rule.id}`, { method: 'PUT', cookie, body: { ...body, enabled: false } })).json<Rule>()
    expect(edited.enabled).toBe(false)
    for (let i = 1; i < 20; i++) await call('/api/admin/feedback/rules', { method: 'POST', cookie, body: { ...body, title: `Aturan ${i}` } })
    expect((await call('/api/admin/feedback/rules', { method: 'POST', cookie, body })).status).toBe(409)
    expect((await call(`/api/admin/feedback/rules/${rule.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await (await call(`/api/admin/feedback/rules?productId=${product.id}`, { cookie })).json<Rule[]>()).toHaveLength(19)
    expect((await call(`/api/admin/feedback/rules/${rule.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('shows the provider state without the key, and tests the connection', async () => {
    const { cookie } = await setup()
    const state = await (await call('/api/admin/feedback/ai', { cookie })).text()
    expect(state).not.toContain('sk-test')
    expect(JSON.parse(state)).toMatchObject({ baseUrl: BASE, keySet: true, model: 'fake-1', report: { days: 30, rows: [] } })
    provider({ text: 'ok' })
    expect(await (await call('/api/admin/feedback/ai/test', { method: 'POST', cookie })).json()).toMatchObject({ ok: true, reply: 'ok' })
  })
})
