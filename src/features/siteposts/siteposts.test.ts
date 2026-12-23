// Pos & halaman (SPEC section 14), the dashboard's side, against the fake site of sites/test-helpers.ts: TC-42, TC-53, TC-54, the
// dashboard's half of TC-52 and TC-55, and what the Worker refuses to send or to believe. What WordPress does with the commands
// is tried on a real one in wordpress/jagawp-connector/tests/posts.ts.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { SITE_MESSAGES, type ActivityEntry, type LoginResult } from '@/features/sites/contract'
import { addSite, AJAX, connect, fakeSite, member, raw, retry } from '@/features/sites/test-helpers'
import { parsePostList, POST_MESSAGES, type Post, type PostList, type PostResult } from './contract'

afterEach(() => { vi.restoreAllMocks() })

async function ready(connector = '0.5.0') {
  const { cookie } = await bootstrapAdmin()
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  site.state = { ...site.state, connector }
  await retry(cookie, ticket.site.id)
  site.commands.length = 0
  return { cookie, site, id: ticket.site.id }
}
const REV = 'a'.repeat(32)
const post = (over: Partial<Post> = {}): Post => ({
  id: 5, type: 'post', title: 'Halo', slug: 'halo', status: 'publish', date: '2026-12-01T08:00:00', author: 'Admin', categories: [{ id: 1, name: 'Kabar' }], tags: ['satu'],
  password: false, sticky: false, editing: null, late: false, special: null, link: 'https://wp.example.com/halo/', rev: REV, ...over,
})
const NONE = { publish: 0, future: 0, draft: 0, pending: 0, private: 0, trash: 0 }
const LIST: PostList = { posts: [post()], next: true, counts: { post: { ...NONE, publish: 21 }, page: NONE }, timezone: 'Asia/Jakarta', now: '2026-12-23T10:00:00', trash_days: 30, cron_late: false }

const list = (cookie: string, id: number, query = '') => call(`/api/sites/${id}/posts${query}`, { cookie })
const change = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}/posts`, { method: 'POST', cookie, body })
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
const item = (id = 5, title = 'Halo') => ({ id, rev: REV, title })
const done = (id: number, title: string, over: Record<string, unknown> = {}) =>
  ({ id, ok: true, title, from: { title, slug: 'halo', status: 'draft' }, post: post({ id, title }), slug_taken: false, ...over })

describe('Pos & halaman: the list', () => {
  it('asks the site as its login user, and stores and logs nothing (TC-42)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.posts = () => Response.json({ ok: true, ...LIST })
    const tables = await raw<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND (name LIKE 'sit_%' OR name LIKE 'pst_%')")
    const rows = async () => Promise.all(tables.map(async ({ name }) => (await raw<{ n: number }>(`SELECT count(*) AS n FROM ${name}`))[0].n))
    const before = await rows()
    const response = await list(cookie, id)
    expect([response.status, await response.json()]).toEqual([200, LIST])
    await list(cookie, id, '?type=page&status=trash&category=7&search=%20promo%20&page=3')
    expect(site.commands).toEqual([
      { action: 'posts', args: { user: 'admin', type: '', status: '', category: 0, search: '', page: 1 } },
      { action: 'posts', args: { user: 'admin', type: 'page', status: 'trash', category: 7, search: 'promo', page: 3 } },
    ])
    expect(await rows()).toEqual(before)
  })

  it('refuses a filter or a page out of range without calling the site', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    for (const query of ['?type=product', '?status=any', '?category=-1', '?category=x', '?page=0', `?search=${'x'.repeat(101)}`, '?type=toString']) {
      const response = await list(cookie, id, query)
      expect([query, response.status, await response.json()]).toEqual([query, 400, { error: POST_MESSAGES.badQuery }])
    }
    expect(await (await list(cookie, id, '?page=1001')).json()).toEqual({ error: POST_MESSAGES.tooManyResults })
    expect(site.commands).toEqual([])
  })

  it('believes only a well-formed answer, and drops what it does not know', () => {
    expect(parsePostList(LIST)).toEqual(LIST)
    // Whatever else a site sends is not passed on, and a link is a web address.
    expect(parsePostList({ ...LIST, posts: [{ ...post(), content: 'rahasia', post_password: 'x', link: 'javascript:alert(1)' }] })).toEqual({ ...LIST, posts: [post({ link: null })] })
    for (const posts of [[{ ...post(), status: 'inherit' }], [{ ...post(), type: 'product' }], [{ ...post(), rev: 'x' }], [{ ...post(), date: 'besok' }], [{ ...post(), id: 0 }],
      [{ ...post(), categories: [{ id: 1 }] }], Array.from({ length: 21 }, (_, i) => post({ id: i + 1 }))]) expect(parsePostList({ ...LIST, posts })).toBeNull()
    expect(parsePostList({ ...LIST, now: '' })).toBeNull()
  })

  it('lists the site’s categories by name', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.post_terms = () => Response.json({ ok: true, categories: [{ id: 3, name: 'Promo', parent: 'Kabar' }, { id: 4, name: 'Promo', parent: null }] })
    const response = await call(`/api/sites/${id}/post-terms?search=pro`, { cookie })
    expect(await response.json()).toEqual({ categories: [{ id: 3, name: 'Promo', parent: 'Kabar' }, { id: 4, name: 'Promo', parent: null }] })
    expect(site.commands).toEqual([{ action: 'post_terms', args: { user: 'admin', search: 'pro' } }])
  })
})

describe('Pos & halaman: who and when', () => {
  it('answers 404 to a member, and does not call a paused, unconnected, or restoring site (TC-42)', { timeout: 30_000 }, async () => {
    const { cookie, site, id } = await ready()
    const other = await member(cookie)
    const attempts = (who: string, target: number) => Promise.all([
      list(who, target), call(`/api/sites/${target}/post-terms`, { cookie: who }), change(who, target, { op: 'trash', items: [item()] }),
    ])
    expect((await attempts(other, id)).map(response => response.status)).toEqual([404, 404, 404])
    const refusals = async (target: number) => Promise.all((await attempts(cookie, target)).map(async response => [response.status, await response.json()]))

    await raw(`INSERT INTO bak_restores (id, site_id, backup_id, backup_at, scope, status, step, started_at, actor)
      VALUES ('r', ?, 'b', '2026-12-01T00:00:00Z', 'both', 'running', 'files', '2026-12-01T00:00:00Z', 'Admin')`, id)
    expect(await refusals(id)).toEqual(Array(3).fill([409, { error: POST_MESSAGES.restoring }]))
    await raw("UPDATE bak_restores SET status = 'done'")

    await raw('UPDATE sit_sites SET login_user = NULL WHERE id = ?', id)
    expect(await refusals(id)).toEqual(Array(3).fill([409, { error: SITE_MESSAGES.noLoginUser }]))
    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    expect(await refusals(id)).toEqual(Array(3).fill([409, { error: SITE_MESSAGES.paused }]))
    expect(await refusals((await addSite(cookie, 'Baru')).site.id)).toEqual(Array(3).fill([409, { error: SITE_MESSAGES.notConnected }]))
    expect(site.commands).toEqual([])
  })

  it('sends nothing to a connector older than 0.5.0, the editor link too (TC-54)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready('0.4.0')
    const responses = await Promise.all([
      list(cookie, id), call(`/api/sites/${id}/post-terms`, { cookie }), change(cookie, id, { op: 'trash', items: [item()] }), call(`/api/sites/${id}/login`, { method: 'POST', cookie, body: { post: 5 } }),
    ])
    for (const response of responses) expect([response.status, await response.json()]).toEqual([409, { error: SITE_MESSAGES.postsOld }])
    expect([site.commands, site.logins]).toEqual([[], []])
    // The plain login still works there.
    expect((await call(`/api/sites/${id}/login`, { method: 'POST', cookie })).status).toBe(200)
  })
})

describe('Pos & halaman: changes', () => {
  it('sends one change, answers the new row, and logs the title with what changed (TC-53)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const next = post({ title: 'Halo lagi', slug: 'halo-2', categories: [{ id: 2, name: 'Promo' }, { id: 3, name: 'Acara' }] })
    site.handle.post_change = () => Response.json({ ok: true, results: [done(5, 'Halo', { post: next, slug_taken: true })] })
    const response = await change(cookie, id, { op: 'edit', items: [item()], title: ' Halo lagi ', slug: 'halo', categories: [2, 3, 2], status: 'publish' })
    expect([response.status, await response.json()]).toEqual([200, { results: [{ id: 5, title: 'Halo', ok: true, post: next, slug_taken: true }] satisfies PostResult[] }])
    expect(site.commands).toEqual([{ action: 'post_change', args: { user: 'admin', op: 'edit', items: [{ id: 5, rev: REV }], title: 'Halo lagi', slug: 'halo', categories: [2, 3], status: 'publish' } }])
    expect((await activity(cookie, id))[0]).toMatchObject({
      action: 'Ubah pos', target: 'Halo', result: 'berhasil',
      detail: 'Judul: Halo menjadi Halo lagi. Slug: halo menjadi halo-2. Status: Draf menjadi Terbit. Kategori: Promo, Acara.',
    })
  })

  it('has its own entry for scheduling, the trash, restoring, and deleting', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const ops: [Record<string, unknown>, Partial<Post> | null, string, string][] = [
      [{ op: 'schedule', at: '2026-12-31T08:00' }, { status: 'future', date: '2026-12-31T08:00:00' }, 'Jadwalkan pos', 'Status: Draf menjadi Terjadwal. Waktu: 31 Des 2026, 08.00 di jam situs.'],
      [{ op: 'trash' }, { status: 'trash' }, 'Pindahkan pos ke sampah', ''],
      [{ op: 'restore' }, { status: 'draft' }, 'Kembalikan pos', ''],
      [{ op: 'delete' }, null, 'Hapus pos permanen', ''],
    ]
    for (const [body, row, action, detail] of ops) {
      site.handle.post_change = () => Response.json({ ok: true, results: [done(5, 'Halo', { post: row && post(row) })] })
      expect((await change(cookie, id, { ...body, items: [item()] })).status).toBe(200)
      expect((await activity(cookie, id))[0]).toMatchObject({ action, target: 'Halo', result: 'berhasil', detail })
    }
  })

  it('logs each post on its own; a refused one is told in words, one without its turn is not logged (TC-52, TC-53)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const before = (await activity(cookie, id)).length
    site.handle.post_change = () => Response.json({ ok: true, results: [
      done(1, 'Satu', { post: post({ id: 1, status: 'trash' }) }),
      { id: 2, ok: false, title: 'Dua', code: 'locked', message: 'Budi' },
      { id: 3, ok: false, title: '', code: 'special_front', message: '' },
      { id: 4, ok: false, title: 'Empat', code: 'time', message: '' },
    ] })
    const { results } = await (await change(cookie, id, { op: 'trash', items: [1, 2, 3, 4].map(n => item(n, '')) })).json<{ results: PostResult[] }>()
    expect(results.map(result => result.ok || [result.error, result.done])).toEqual([
      true, ['Sedang diedit oleh Budi di WordPress. Coba lagi setelah editornya ditutup.', true],
      ['Halaman ini dipakai situs sebagai halaman depan. Ubah dulu di WordPress.', true], [POST_MESSAGES.notDone, false],
    ])
    const entries = await activity(cookie, id)
    expect(entries.length).toBe(before + 3)
    expect(entries.slice(0, 3).map(entry => [entry.target, entry.result]).reverse()).toEqual([['Satu', 'berhasil'], ['Dua', 'gagal'], ['#3', 'gagal']])
  })

  it('leaves a change without an answer as not known, and never sends it again (TC-53)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.post_change = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }
    const response = await change(cookie, id, { op: 'trash', items: [item(1, 'Satu'), item(2, 'Dua')] })
    expect(response.status).toBe(409)
    expect(site.commands.length).toBe(1)
    const unknown = (await activity(cookie, id)).slice(0, 2)
    expect(unknown.map(entry => [entry.target, entry.result])).toEqual([['Dua', 'tidak diketahui'], ['Satu', 'tidak diketahui']])
    expect(unknown[0].detail).toContain('Muat ulang daftar untuk melihat hasilnya.')
    // An answer about other posts than those asked for is no answer.
    for (const results of [[done(9, 'Lain')], [], [done(1, 'Satu'), done(2, 'Dua')], [{ id: 1, ok: true, title: 'Satu', post: { id: 1 } }]]) {
      site.handle.post_change = () => Response.json({ ok: true, results })
      expect(await (await change(cookie, id, { op: 'trash', items: [item(1)] })).json()).toEqual({ error: SITE_MESSAGES.badState })
    }
    // The site refusing the whole command is a certain failure.
    site.handle.post_change = () => Response.json({ ok: false, error: 'failed', code: 'past_time', message: '' }, { status: 422 })
    expect(await (await change(cookie, id, { op: 'schedule', at: '2020-01-01T08:00', items: [item(1, 'Satu')] })).json()).toEqual({ error: SITE_MESSAGES.pastPostTime })
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Jadwalkan pos', target: 'Satu', result: 'gagal' })
  })

  it('refuses a malformed change with its reason, without calling the site', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const cases: [unknown, string][] = [
      [null, POST_MESSAGES.badChange], [{ op: 'trash', items: [] }, POST_MESSAGES.badChange], [{ op: 'empty', items: [item()] }, POST_MESSAGES.badChange],
      [{ op: 'trash', items: [item(), item()] }, POST_MESSAGES.badChange], [{ op: 'trash', items: [{ id: 5, rev: 'x' }] }, POST_MESSAGES.badChange],
      [{ op: 'trash', items: Array.from({ length: 21 }, (_, i) => item(i + 1)) }, POST_MESSAGES.tooMany],
      [{ op: 'edit', items: [item()] }, POST_MESSAGES.badChange], [{ op: 'edit', items: [item()], title: '  ' }, POST_MESSAGES.badTitle],
      [{ op: 'edit', items: [item()], title: 'x'.repeat(301) }, POST_MESSAGES.badTitle], [{ op: 'edit', items: [item()], slug: '' }, POST_MESSAGES.badSlug],
      [{ op: 'edit', items: [item()], categories: [] }, POST_MESSAGES.noCategories], [{ op: 'edit', items: [item()], status: 'trash' }, POST_MESSAGES.badChange],
      [{ op: 'edit', items: [item()], status: 'future' }, POST_MESSAGES.badChange], [{ op: 'edit', items: [item(1), item(2)], title: 'Sama' }, POST_MESSAGES.badChange],
      [{ op: 'schedule', items: [item()], at: 'besok' }, POST_MESSAGES.badChange], [{ op: 'schedule', items: [item(1), item(2)], at: '2026-12-31T08:00' }, POST_MESSAGES.badChange],
      [{ op: 'add_category', items: [item()] }, POST_MESSAGES.noCategories],
    ]
    for (const [body, error] of cases) {
      const response = await change(cookie, id, body)
      expect([body, response.status, await response.json()]).toEqual([body, 400, { error }])
    }
    expect(site.commands).toEqual([])
  })
})

describe('Edit di WordPress (TC-55)', () => {
  it('sends the post’s id only, and logs the title without the link', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const open = (body: unknown) => call(`/api/sites/${id}/login`, { method: 'POST', cookie, body })
    const { url } = await (await open({ post: 5 })).json<LoginResult>()
    expect(url).toBe(`${AJAX}?action=jagawp_login&token=${'f'.repeat(64)}`)
    expect(site.posts).toEqual([5])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Login WP Admin', target: 'admin', result: 'berhasil', detail: 'Editor: Pos 5' })
    for (const bad of ['5', 0, -1, 1.5, 'https://evil.example', { id: 5 }]) {
      const response = await open({ post: bad })
      expect([bad, response.status]).toEqual([bad, 400])
    }
    expect(await (await open({ post: 404 })).json()).toEqual({ error: SITE_MESSAGES.noPost })
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Login WP Admin', result: 'gagal', detail: SITE_MESSAGES.noPost })
  })
})
