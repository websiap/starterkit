import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { frameAncestors, originAllowed, type InboxCounts, type InboxPage, type InboxThread, type Message, type PostDetail, type Product, type Board,
  type VisitorConversation, type VisitorThread } from '@/features/feedback/contract'
import type { LiveEvent } from '@/features/feedback/live'
import { toBase64Url, verifySsoToken } from '@/features/feedback/sso'
import inboxSource from './app/Inbox.tsx?raw'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

const main = () => env.DB.get(env.DB.idFromName('main'))
const sql = <T,>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, state) => run(state.storage.sql))

let tokens = 0
const token = () => `i${String(++tokens).padStart(4, '0')}`.padEnd(43, 'y')
let clients = 0
const clientId = () => `client-${++clients}-abcdef`

const SECRET = 'rahasia-sso-kasir-belugro-0123456789abcdef'

async function setup(slug = 'kasir-belugro') {
  const { cookie, user } = await bootstrapAdmin()
  const product = await (await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: slug, slug } })).json<Product>()
  return { cookie, user, product }
}

const visitor = (slug: string, visitorToken: string | null, path: string, options: { method?: string; body?: unknown } = {}) =>
  call(`/api/feedback/v/${slug}${path}`, { ...options, headers: visitorToken ? { 'X-Feedback-Visitor': visitorToken } : {} })

async function start(slug: string, visitorToken: string, body: string, id = clientId()) {
  const response = await visitor(slug, visitorToken, '/conversations', { method: 'POST', body: { body, clientId: id, pageUrl: 'https://app.belugro.example/kasir', pageTitle: 'Kasir' } })
  expect(response.status).toBe(201)
  return response.json<VisitorThread>()
}

const staff = <T,>(cookie: string, path: string, method = 'GET', body?: unknown) =>
  call(path, { cookie, method, body }).then(async response => ({ status: response.status, body: await response.json<T>() }))

/** An HS256 JWT signed with `secret`; `header` and `claims` override the defaults. */
async function jwt(claims: Record<string, unknown>, { secret = SECRET, header = {} }: { secret?: string; header?: Record<string, unknown> } = {}) {
  const part = (value: unknown) => toBase64Url(new TextEncoder().encode(JSON.stringify(value)))
  const data = `${part({ alg: 'HS256', typ: 'JWT', ...header })}.${part({ aud: 'kasir-belugro', exp: Math.floor(Date.now() / 1000) + 300, ...claims })}`
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return `${data}.${toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))))}`
}

describe('widget origins', () => {
  const domains = 'https://*.belugro.example\nhttp://localhost:5300'
  it('matches wildcard subdomains as CSP does', () => {
    expect(originAllowed('https://a.belugro.example', domains)).toBe(true)
    expect(originAllowed('https://a.b.belugro.example', domains)).toBe(true)
    expect(originAllowed('https://belugro.example', domains)).toBe(false)
    expect(originAllowed('https://evilbelugro.example', domains)).toBe(false)
    expect(originAllowed('http://a.belugro.example', domains)).toBe(false)
    expect(originAllowed('https://a.belugro.example:8443', domains)).toBe(false)
    expect(originAllowed('http://localhost:5300', domains)).toBe(true)
    expect(originAllowed('http://localhost:5301', domains)).toBe(false)
    expect(originAllowed('null', domains)).toBe(false)
    expect(frameAncestors(domains)).toBe('https://*.belugro.example http://localhost:5300')
    expect(frameAncestors('')).toBe("'none'")
  })
})

describe('widget loader and page', () => {
  it('writes the product settings into the loader, frames only from widget domains, and idles for unknown products', async () => {
    const { cookie, product } = await setup()
    await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body: { widgetDomains: 'https://*.belugro.example', settings: { launcherAlign: 'left' } } })
    const loader = await call('/widget.js?p=kasir-belugro')
    expect(loader.headers.get('content-type')).toContain('javascript')
    const script = await loader.text()
    expect(script).toContain('"domains":"https://*.belugro.example"')
    expect(script).toContain('"align":"left"')
    expect(script).toContain('://*.')
    expect(script).not.toContain('</script')
    expect(await (await call('/widget.js?p=tidak-ada')).text()).toContain('Widget tidak aktif')

    const page = await call('/widget/kasir-belugro')
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toBe('frame-ancestors https://*.belugro.example')
    expect(await page.text()).toContain('id="fw-data"')
    await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body: { settings: { widgetEnabled: false } } })
    expect((await call('/widget/kasir-belugro')).status).toBe(404)
    expect(await (await call('/widget.js?p=kasir-belugro')).text()).toContain('Widget tidak aktif')
  })
})

describe('SSO tokens', () => {
  it('accepts only a fresh HS256 token for this product, signed with its secret', async () => {
    const now = Date.now()
    const check = async (value: string) => {
      const result = await verifySsoToken(value, SECRET, 'kasir-belugro', now)
      return 'refused' in result ? result.refused : result.claims
    }
    expect(await check(await jwt({ sub: 'u-1', name: 'Rina', email: 'rina@example.test', avatar: 'javascript:x' })))
      .toEqual({ sub: 'u-1', name: 'Rina', email: 'rina@example.test', avatar: '' })
    expect(await check(await jwt({ sub: 'u-1', exp: Math.floor(now / 1000) - 120 }))).toBe('expired')
    expect(await check(await jwt({ sub: 'u-1', exp: Math.floor(now / 1000) + 3600 }))).toBe('lifetime')
    expect(await check(await jwt({ sub: 'u-1' }, { secret: 'secret-lain-0123456789abcdef0123456789' }))).toBe('signature')
    expect(await check(await jwt({ sub: 'u-1' }, { header: { alg: 'none' } }))).toBe('alg')
    expect(await check(await jwt({ sub: 'u-1' }, { header: { alg: 'HS512' } }))).toBe('alg')
    expect(await check(await jwt({ sub: 'u-1', aud: 'tumpiru' }))).toBe('audience')
    expect(await check(await jwt({ name: 'Tanpa sub' }))).toBe('subject')
    expect(await check('a.b')).toBe('malformed')
  })
})

describe('conversations', () => {
  it('starts open with the team line, retries by client id, reads after a seq, and keeps notes from the visitor', async () => {
    const { cookie, product } = await setup()
    const a = token()
    const id = clientId()
    const thread = await start('kasir-belugro', a, 'Printer tidak mau mencetak struk', id)
    expect(thread.conversation).toMatchObject({ status: 'open', subject: 'Printer tidak mau mencetak struk', last_seq: 2, unread: 0 })
    expect(thread.messages.map(message => [message.seq, message.role, message.body])).toEqual([
      [1, 'visitor', 'Printer tidak mau mencetak struk'], [2, 'system', 'Tim kami akan membalas di sini.'],
    ])
    const retry = await start('kasir-belugro', a, 'Printer tidak mau mencetak struk', id)
    expect(retry.conversation.id).toBe(thread.conversation.id)
    const conversationId = thread.conversation.id

    // Another visitor, or no token, never sees it.
    expect((await visitor('kasir-belugro', token(), `/conversations/${conversationId}`)).status).toBe(404)
    expect((await visitor('kasir-belugro', null, `/conversations/${conversationId}`)).status).toBe(404)
    expect(await (await visitor('kasir-belugro', null, '/conversations')).json()).toEqual([])

    const counts = await staff<InboxCounts>(cookie, '/api/feedback/inbox/counts')
    expect(counts.body).toEqual({ total: 1, products: { [product.id]: 1 } })
    const reply = await staff<Message>(cookie, `/api/feedback/conversations/${conversationId}/messages`, 'POST', { body: 'Sudah dicoba restart?', clientId: 'staff-reply-1' })
    expect(reply.status).toBe(201)
    expect(reply.body).toMatchObject({ seq: 3, role: 'staff', author: 'owner' })
    const again = await staff<Message>(cookie, `/api/feedback/conversations/${conversationId}/messages`, 'POST', { body: 'Sudah dicoba restart?', clientId: 'staff-reply-1' })
    expect(again.body.id).toBe(reply.body.id)
    await staff(cookie, `/api/feedback/conversations/${conversationId}/messages`, 'POST', { body: 'Pelanggan lama', clientId: 'staff-note-1', internal: true })
    expect((await staff<InboxCounts>(cookie, '/api/feedback/inbox/counts')).body.total).toBe(0)

    const after = await (await visitor('kasir-belugro', a, `/conversations/${conversationId}?after=2`)).json<VisitorThread>()
    expect(after.messages.map(message => [message.seq, message.role])).toEqual([[3, 'staff']])
    expect(after.conversation.unread).toBe(1)
    expect(await (await visitor('kasir-belugro', a, '/unread')).json()).toEqual({ unread: 1 })
    expect((await visitor('kasir-belugro', a, `/conversations/${conversationId}/read`, { method: 'POST', body: { seq: 4 } })).status).toBe(200)
    expect(await (await visitor('kasir-belugro', a, '/unread')).json()).toEqual({ unread: 0 })

    const sent = await visitor('kasir-belugro', a, `/conversations/${conversationId}/messages`, { method: 'POST', body: { body: 'Sudah, tetap tidak bisa', clientId: 'visitor-2-abc' } })
    const message = await sent.json<Message>()
    expect(message).toMatchObject({ seq: 5, role: 'visitor' })
    const resent = await visitor('kasir-belugro', a, `/conversations/${conversationId}/messages`, { method: 'POST', body: { body: 'Sudah, tetap tidak bisa', clientId: 'visitor-2-abc' } })
    expect((await resent.json<Message>()).id).toBe(message.id)

    const inbox = await staff<InboxPage>(cookie, `/api/feedback/inbox?filter=open&productId=${product.id}`)
    expect(inbox.body.items).toMatchObject([{ id: conversationId, unread: true, excerpt: 'Sudah, tetap tidak bisa', visitor: { name: 'Tamu', kind: 'guest' } }])
    expect((await staff<InboxPage>(cookie, '/api/feedback/inbox?filter=all&q=printer')).body.items).toHaveLength(1)
    expect((await staff<InboxPage>(cookie, '/api/feedback/inbox?filter=all&q=tidak%20ada')).body.items).toHaveLength(0)
    const full = await staff<InboxThread>(cookie, `/api/feedback/conversations/${conversationId}`)
    expect(full.body.messages.map(item => item.role)).toEqual(['visitor', 'system', 'staff', 'note', 'visitor'])
    expect(full.body).toMatchObject({ page_url: 'https://app.belugro.example/kasir', page_title: 'Kasir', visitor_panel: { kind: 'guest', name: 'Tamu' } })
    expect((await staff(cookie, `/api/feedback/conversations/${conversationId}/read`, 'POST')).status).toBe(200)
    expect((await staff<InboxCounts>(cookie, '/api/feedback/inbox/counts')).body.total).toBe(0)
  })

  it('snoozes until the alarm wakes it, closes, and reopens with the team line when the visitor writes', async () => {
    const { cookie } = await setup()
    const a = token()
    const { conversation } = await start('kasir-belugro', a, 'Cara ekspor laporan?')
    const until = Date.now() + 60 * 60 * 1000
    const snoozed = await staff<{ status: string }>(cookie, `/api/feedback/conversations/${conversation.id}/snooze`, 'POST', { until })
    expect(snoozed.body.status).toBe('snoozed')
    expect((await staff(cookie, `/api/feedback/conversations/${conversation.id}/snooze`, 'POST', { until: Date.now() - 1 })).status).toBe(400)
    expect((await staff<InboxPage>(cookie, '/api/feedback/inbox?filter=snoozed')).body.items).toHaveLength(1)

    await sql(db => {
      db.exec('UPDATE fb_conversations SET snooze_until = ? WHERE id = ?', Date.now() - 1000, conversation.id)
      db.exec('UPDATE fb_jobs SET run_at = ?', Date.now() - 1000)
    })
    expect(await runDurableObjectAlarm(main())).toBe(true)
    expect((await staff<InboxThread>(cookie, `/api/feedback/conversations/${conversation.id}`)).body.status).toBe('open')
    expect(await sql(db => db.exec('SELECT COUNT(*) AS n FROM fb_jobs').one().n)).toBe(0)

    expect((await staff<{ status: string }>(cookie, `/api/feedback/conversations/${conversation.id}/close`, 'POST')).body.status).toBe('closed')
    expect((await staff(cookie, `/api/feedback/conversations/${conversation.id}/snooze`, 'POST', { until })).status).toBe(409)
    await visitor('kasir-belugro', a, `/conversations/${conversation.id}/messages`, { method: 'POST', body: { body: 'Satu lagi', clientId: clientId() } })
    const reopened = await (await visitor('kasir-belugro', a, `/conversations/${conversation.id}`)).json<VisitorThread>()
    expect(reopened.conversation.status).toBe('open')
    expect(reopened.messages.slice(-2).map(message => [message.role, message.body])).toEqual([['visitor', 'Satu lagi'], ['system', 'Tim kami akan membalas di sini.']])
  })

  it('refuses guests when the product turned them off', async () => {
    const { cookie, product } = await setup()
    await call(`/api/admin/feedback/products/${product.id}`, { method: 'PUT', cookie, body: { settings: { allowGuests: false } } })
    const refused = await visitor('kasir-belugro', token(), '/conversations', { method: 'POST', body: { body: 'Halo', clientId: clientId() } })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({ code: 'guests-off' })
  })
})

describe('identify and visitor data', () => {
  it('moves a guest’s data to the identified user, keeps editing open, and keeps the other browser’s token', async () => {
    const { cookie, product } = await setup()
    expect((await call(`/api/admin/feedback/products/${product.id}/sso`, { method: 'PUT', cookie, body: { secret: SECRET } })).status).toBe(200)
    const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie })).json<Board[]>()
    const laptop = token(), phone = token()

    // As a guest on the laptop: a conversation, a post (voting for it), and a vote on someone else's post.
    const { conversation } = await start('kasir-belugro', laptop, 'Struk terpotong')
    const own = await (await visitor('kasir-belugro', laptop, '/posts', { method: 'POST', body: { boardId: boards[0]!.id, title: 'Struk 80mm' } })).json<PostDetail>()
    const other = await (await visitor('kasir-belugro', token(), '/posts', { method: 'POST', body: { boardId: boards[0]!.id, title: 'Mode gelap' } })).json<PostDetail>()
    await visitor('kasir-belugro', laptop, `/posts/${other.id}/vote`, { method: 'POST' })

    // The same user already voted on `other` from the phone.
    expect((await visitor('kasir-belugro', phone, '/identify', { method: 'POST', body: { token: await jwt({ sub: 'u-42', name: 'Rina' }) } })).status).toBe(200)
    await visitor('kasir-belugro', phone, `/posts/${other.id}/vote`, { method: 'POST' })
    expect((await visitor('kasir-belugro', laptop, '/identify', { method: 'POST', body: { token: await jwt({ sub: 'u-42', name: 'Rina' }) } })).status).toBe(200)

    const onPhone = await (await visitor('kasir-belugro', phone, '/conversations')).json<VisitorConversation[]>()
    expect(onPhone.map(item => item.id)).toEqual([conversation.id])
    expect((await (await visitor('kasir-belugro', phone, `/posts/${other.id}`)).json<PostDetail>())).toMatchObject({ vote_count: 2, voted: true })
    const editable = await visitor('kasir-belugro', laptop, `/posts/${own.id}`, { method: 'PUT', body: { title: 'Struk 80 mm' } })
    expect(editable.status).toBe(200)
    expect((await staff<InboxThread>(cookie, `/api/feedback/conversations/${conversation.id}`)).body.visitor).toMatchObject({ name: 'Rina', kind: 'sso' })

    // Refused tokens; SSO off answers its own code.
    const forged = await visitor('kasir-belugro', token(), '/identify', { method: 'POST', body: { token: await jwt({ sub: 'u-42' }, { secret: 'bukan-rahasianya-0123456789abcdefghij' }) } })
    expect(forged.status).toBe(401)
    await call('/api/admin/feedback/products', { method: 'POST', cookie, body: { name: 'Tumpiru', slug: 'tumpiru' } })
    const off = await visitor('tumpiru', token(), '/identify', { method: 'POST', body: { token: await jwt({ sub: 'u-42', aud: 'tumpiru' }) } })
    expect(await off.json()).toMatchObject({ code: 'sso-off' })

    // Logout: the laptop's next conversation belongs to a new guest.
    await visitor('kasir-belugro', laptop, '/logout', { method: 'POST' })
    expect(await (await visitor('kasir-belugro', laptop, '/conversations')).json()).toEqual([])
    expect(await (await visitor('kasir-belugro', phone, '/conversations')).json<VisitorConversation[]>()).toHaveLength(1)
  })

  it('deletes a visitor with merged guests: conversations and votes go, posts stay with no author', async () => {
    const { cookie, product } = await setup()
    await call(`/api/admin/feedback/products/${product.id}/sso`, { method: 'PUT', cookie, body: { secret: SECRET } })
    const boards = await (await call(`/api/feedback/boards?productId=${product.id}`, { cookie })).json<Board[]>()
    const a = token()
    const { conversation } = await start('kasir-belugro', a, 'Tolong hapus data saya')
    const created = await (await visitor('kasir-belugro', a, '/posts', { method: 'POST', body: { boardId: boards[0]!.id, title: 'Integrasi QRIS' } })).json<PostDetail>()
    await sql(db => db.exec('UPDATE fb_posts SET conversation_id = ? WHERE id = ?', conversation.id, created.id))
    await visitor('kasir-belugro', a, '/identify', { method: 'POST', body: { token: await jwt({ sub: 'hapus-saya' }) } })
    const thread = (await staff<InboxThread>(cookie, `/api/feedback/conversations/${conversation.id}`)).body

    const member = await accountSession(cookie, 'tim-support')
    expect((await call(`/api/admin/feedback/visitors/${thread.visitor.id}?productId=${product.id}`, { method: 'DELETE', cookie: member })).status).toBe(403)
    expect((await call(`/api/admin/feedback/visitors/${thread.visitor.id}?productId=${product.id + 1}`, { method: 'DELETE', cookie })).status).toBe(404)
    expect((await call(`/api/admin/feedback/visitors/${thread.visitor.id}?productId=${product.id}`, { method: 'DELETE', cookie })).status).toBe(200)

    expect((await staff(cookie, `/api/feedback/conversations/${conversation.id}`)).status).toBe(404)
    const post = await (await call(`/api/feedback/posts/${created.id}?productId=${product.id}`, { cookie })).json<PostDetail>()
    expect(post).toMatchObject({ vote_count: 0, author: { name: 'Pengguna dihapus', deleted: true } })
    expect(await sql(db => db.exec('SELECT conversation_id FROM fb_posts WHERE id = ?', created.id).one().conversation_id)).toBeNull()
    expect(await sql(db => db.exec('SELECT COUNT(*) AS n FROM fb_visitors').one().n)).toBe(0)
    expect(await sql(db => db.exec('SELECT COUNT(*) AS n FROM fb_visitor_tokens').one().n)).toBe(0)
  })
})

describe('Inbox layout', () => {
  // workerd lays nothing out: this keeps the two rules that stop a long name or link from widening the page (checked in
  // a browser at 390 to 1440 px).
  it('does not let its content widen the page, and wraps unbroken text inside a bubble', () => {
    expect(inboxSource).toMatch(/calc\(100dvh-3\.5rem\)/)
    expect(inboxSource).toMatch(/className="[^"]*\[contain:inline-size\][^"]*break-words[^"]*calc\(100dvh-3\.5rem\)/)
    expect(inboxSource).not.toMatch(/inline-block whitespace-pre-wrap/)
  })
})

describe('live sockets', () => {
  const settle = () => new Promise(resolve => setTimeout(resolve, 50))

  async function listen(response: Response) {
    expect(response.status).toBe(101)
    const ws = response.webSocket!
    ws.accept()
    const events: LiveEvent[] = []
    let closed: number | null = null
    ws.addEventListener('message', event => { events.push(JSON.parse(String(event.data)) as LiveEvent) })
    ws.addEventListener('close', event => { closed = event.code })
    return { ws, events, closed: () => closed }
  }

  it('tells staff and the visitor which conversation changed; a deleted account’s socket closes', async () => {
    const { cookie } = await setup()
    expect((await call('/api/feedback/live', { headers: { Upgrade: 'websocket' } })).status).toBe(401)
    expect((await call('/api/feedback/live', { cookie, headers: { Upgrade: 'websocket', Origin: 'https://evil.example' } })).status).toBe(403)
    const member = await accountSession(cookie, 'agen')
    const team = await listen(await call('/api/feedback/live', { cookie: member, headers: { Upgrade: 'websocket', Origin: ORIGIN } }))

    const a = token()
    expect((await visitor('kasir-belugro', a, '/live/ticket', { method: 'POST' })).status).toBe(404)
    const { conversation } = await start('kasir-belugro', a, 'Halo tim')
    const { ticket } = await (await visitor('kasir-belugro', a, '/live/ticket', { method: 'POST' })).json<{ ticket: string }>()
    expect((await call(`/api/feedback/v/kasir-belugro/live?ticket=${ticket}x`, { headers: { Upgrade: 'websocket', Origin: ORIGIN } })).status).toBe(401)
    const widget = await listen(await call(`/api/feedback/v/kasir-belugro/live?ticket=${ticket}`, { headers: { Upgrade: 'websocket', Origin: ORIGIN } }))
    const stranger = token()
    await start('kasir-belugro', stranger, 'Orang lain')
    await settle()
    widget.events.length = 0
    team.events.length = 0

    await staff(cookie, `/api/feedback/conversations/${conversation.id}/messages`, 'POST', { body: 'Halo juga', clientId: clientId() })
    await settle()
    expect(widget.events).toEqual([{ t: 'conversation', id: conversation.id, productId: expect.any(Number), seq: 3 }])
    expect(team.events).toHaveLength(1)
    expect(JSON.stringify(widget.events)).not.toContain('Halo juga')

    const agentId = await sql(db => db.exec<{ id: number }>("SELECT id FROM users WHERE username = 'agen'").one().id)
    expect((await call(`/api/admin/users/${agentId}`, { method: 'DELETE', cookie })).status).toBe(200)
    await settle()
    expect(team.closed()).toBe(4001)
    widget.ws.close()
  })
})
