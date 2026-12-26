import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Board, ChangelogEntry, InboxThread, Message, PostDetail, Product, VisitorThread } from '@/features/feedback/contract'
import { staffName } from '@/features/feedback/staff-name'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// What visitors get never holds the sign-in name of a team member: the team signs in as `masukrahasia` here.
const LOGIN = 'masukrahasia'
const SLUG = 'kasir-belugro'
const VISITOR = 'staff-name-visitor'.padEnd(43, 'x')

const visitor = (path: string, options: { method?: string; body?: unknown } = {}) =>
  call(`/api/feedback/v/${SLUG}${path}`, { ...options, headers: { 'X-Feedback-Visitor': VISITOR } })

async function setup() {
  const admin = (await bootstrapAdmin()).cookie
  const product = await (await call('/api/admin/feedback/products', { method: 'POST', cookie: admin, body: { name: 'Kasir Belugro', slug: SLUG } })).json<Product>()
  const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie: admin })).json<Board[]>()
  const cookie = await accountSession(admin, LOGIN)
  const rename = async (display_name: string) => expect((await call('/api/auth/profile', { method: 'PUT', cookie, body: { display_name } })).status).toBe(200)
  return { admin, cookie, product, board: boards[0]!, rename }
}

afterEach(() => { vi.restoreAllMocks() })

describe('staffName', () => {
  it('shows staff who it was and visitors a chosen display name, else the product’s name', () => {
    const cases: [string | null, string | null, string, string][] = [
      ['sari', 'Sari Dewi', 'Sari Dewi', 'Sari Dewi'],
      ['sari', '', 'sari', 'Belugro'],
      ['sari', 'sari', 'sari', 'Belugro'],
      [null, null, 'Mantan anggota tim', 'Mantan anggota tim'],
    ]
    for (const [username, display_name, staff, seen] of cases) {
      expect([staffName({ username, display_name }, null), staffName({ username, display_name }, 'Belugro')]).toEqual([staff, seen])
    }
  })
})

describe('the sign-in name of a team member', () => {
  it('is in no public answer about a post: API, page, and its data', async () => {
    const { cookie, product, board, rename } = await setup()
    const post = await (await call('/api/feedback/posts', { method: 'POST', cookie, body: { productId: product.id, boardId: board.id, title: 'Rencana cetak struk' } })).json<PostDetail>()
    const comment = (parentId?: number) => call(`/api/feedback/posts/${post.id}/comments`, { method: 'POST', cookie, body: { productId: product.id, body: 'Sedang dikerjakan', parentId } })
    const first = await (await comment()).json<{ id: number }>()
    await comment(first.id)
    const read = async () => {
      const api = await (await visitor(`/posts/${post.id}`)).text()
      const own = await (await visitor(`/posts/${post.id}/comments`, { method: 'POST', body: { body: 'Terima kasih', parentId: first.id } })).text()
      const pages = await Promise.all(['', `/masukan/${post.slug}`, '/roadmap', '/rilis', '/bantuan'].map(async path => (await call(`/p/${SLUG}${path}`)).text()))
      return { detail: JSON.parse(api) as PostDetail, all: [api, own, ...pages].join('\n'), page: pages[1]! }
    }

    const before = await read()
    expect(before.all).not.toContain(LOGIN)
    expect(before.detail.author).toEqual({ kind: 'staff', name: 'Kasir Belugro', deleted: false })
    expect(before.detail.comments[0]!.author).toEqual({ kind: 'staff', name: 'Kasir Belugro', deleted: false })
    // The author, the comment, and the reply under it are all marked as the team's.
    expect(before.page.match(/>Tim<\/span>/g)).toHaveLength(3)
    // The team still sees who it was.
    expect((await (await call(`/api/feedback/posts/${post.id}?productId=${product.id}`, { cookie })).json<PostDetail>()).author!.name).toBe(LOGIN)

    await rename('Sari Dewi')
    const after = await read()
    expect(after.all).not.toContain(LOGIN)
    expect(after.detail.comments[0]!.author.name).toBe('Sari Dewi')
    expect(after.page).toContain('Sari Dewi')
  })

  it('is in no answer of the widget, also when a visitor sends a team message’s client id again', async () => {
    const { cookie, rename } = await setup()
    const started = await (await visitor('/conversations', { method: 'POST', body: { body: 'Printer tidak mencetak', clientId: 'visitor-first-1' } })).json<VisitorThread>()
    const path = `/conversations/${started.conversation.id}`
    const reply = await (await call(`/api/feedback${path}/messages`, { method: 'POST', cookie, body: { body: 'Kami cek', clientId: 'staff-reply-01' } })).json<Message>()
    expect(reply.author).toBe(LOGIN)

    const text = await (await visitor(path)).text()
    expect(text).not.toContain(LOGIN)
    expect((JSON.parse(text) as VisitorThread).messages.at(-1)).toMatchObject({ role: 'staff', author: 'Kasir Belugro' })
    const again = await (await visitor(`${path}/messages`, { method: 'POST', body: { body: 'x', clientId: 'staff-reply-01' } })).text()
    expect(again).not.toContain(LOGIN)
    expect(await (await visitor('/conversations')).text()).not.toContain(LOGIN)

    await rename('Sari Dewi')
    expect((await (await visitor(path)).json<VisitorThread>()).messages.at(-1)!.author).toBe('Sari Dewi')
    expect((await (await call(`/api/feedback${path}`, { cookie })).json<InboxThread>()).messages.at(-1)!.author).toBe('Sari Dewi')
  })

  it('is not in what the portal reads of a changelog entry', async () => {
    const { admin, cookie, product } = await setup()
    const entry = await (await call('/api/feedback/changelog', { method: 'POST', cookie, body: { productId: product.id, title: 'Retur lebih rapi', postIds: [] } })).json<ChangelogEntry>()
    expect(entry.author).toBe(LOGIN)
    expect((await call(`/api/admin/feedback/changelog/${entry.id}/publish`, { method: 'POST', cookie: admin, body: { productId: product.id, markDone: false } })).status).toBe(200)
    const db = database(env)
    const seen = [await db.feedbackChangelog(product.id, 'public'), await db.feedbackChangelogEntry(product.id, { slug: entry.slug }, 'public')]
    expect(JSON.stringify(seen)).toContain('Retur lebih rapi')
    expect(JSON.stringify(seen)).not.toContain(LOGIN)
  })

  it('is not in what the AI is given', async () => {
    const { admin, cookie } = await setup()
    const started = await (await visitor('/conversations', { method: 'POST', body: { body: 'Halo', clientId: 'visitor-first-2' } })).json<VisitorThread>()
    const path = `/conversations/${started.conversation.id}`
    await call(`/api/feedback${path}/messages`, { method: 'POST', cookie, body: { body: 'Halo dari tim', clientId: 'staff-reply-02' } })
    await call(`/api/feedback${path}/close`, { method: 'POST', cookie })
    const base = 'https://fake-ai.test/v1'
    await call('/api/admin/settings/feedback-ai', { method: 'PUT', cookie: admin, body: { changes: { 'feedback.aiBaseUrl': base, 'feedback.aiApiKey': 'sk-test-0123456789', 'feedback.aiModel': 'fake-1' } } })
    const sent: string[] = []
    const original = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (!(input instanceof Request ? input.url : String(input)).startsWith(base)) return original(input, init)
      sent.push(String(init?.body))
      return new Response('data: {"choices":[{"delta":{"content":"Baik."}}]}\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    })
    const answer = await (await visitor(`${path}/messages`, { method: 'POST', body: { body: 'Masih ada kendala', clientId: 'visitor-next-2' } })).text()
    expect(sent.join()).toContain('Halo dari tim')
    expect(sent.join() + answer).not.toContain(LOGIN)
  })
})
