import { describe, expect, it } from 'vitest'
import { accountSession, call } from '../../../tests/helpers'
import { PAGE_SIZE, type BookmarkDetail, type BookmarkSummaries } from './contract'
import { PDF, PNG, twoUsers, uploadFile } from './testing'

const BOOKMARKS = '/api/keepit/bookmarks'
const get = async <T = BookmarkSummaries>(path: string, cookie: string) => (await call(path, { cookie })).json<T>()

describe('the bookmark page', () => {
  it('saves a link, lists it, and deletes it', async () => {
    const { adminCookie: cookie } = await twoUsers()
    const saved = await call(BOOKMARKS, { method: 'POST', cookie, body: { url: 'https://site.test/a' } })
    expect(saved.status).toBe(201)
    const { id } = await saved.json<{ id: string }>()
    const again = await call(BOOKMARKS, { method: 'POST', cookie, body: { url: 'https://site.test/a' } })
    expect([again.status, await again.json()]).toEqual([200, { id, alreadyExists: true }])
    expect(await get(BOOKMARKS, cookie)).toEqual({
      next: null,
      bookmarks: [{ id, type: 'link', title: 'https://site.test/a', text: '', url: 'https://site.test/a', assetId: null, pdf: false, tags: [], archived: false, favourited: false, createdAt: expect.any(String), status: 'pending' }],
    })
    for (const url of ['javascript:alert(1)', 'kopi', '', undefined]) {
      expect((await call(BOOKMARKS, { method: 'POST', cookie, body: { url } })).status, String(url)).toBe(400)
    }
    expect((await call(`${BOOKMARKS}/${id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await get(BOOKMARKS, cookie)).bookmarks).toEqual([])
  })

  it('pages through the list and through a search', async () => {
    const { app, adminCookie: cookie } = await twoUsers()
    for (let i = 0; i <= PAGE_SIZE; i++) await app.bookmarks.createBookmark.mutate({ type: 'text', text: `kopi ${i}`, createdAt: new Date(1.7e12 + i * 1000) })
    for (const path of [`${BOOKMARKS}?`, `${BOOKMARKS}?q=kopi`]) {
      const first = await get(path, cookie)
      expect(first.bookmarks).toHaveLength(PAGE_SIZE)
      const second = await get(`${path}&cursor=${encodeURIComponent(first.next!)}`, cookie)
      expect([second.bookmarks.length, second.next]).toEqual([1, null])
      expect(new Set([...first.bookmarks, ...second.bookmarks].map(bookmark => bookmark.id)).size).toBe(PAGE_SIZE + 1)
    }
    expect((await get(`${BOOKMARKS}?q=susu`, cookie)).bookmarks).toEqual([])
    for (const query of ['cursor=x', 'q=kopi&cursor=x', `q=${'x'.repeat(1001)}`]) expect((await call(`${BOOKMARKS}?${query}`, { cookie })).status, query.slice(0, 30)).toBe(400)
  })

  it('shows a note in full, and opens files', async () => {
    const { app, key, adminCookie: cookie } = await twoUsers()
    const text = 'Panjang '.repeat(200)
    const { id } = await app.bookmarks.createBookmark.mutate({ type: 'text', text, note: 'mine' })
    expect((await get(BOOKMARKS, cookie)).bookmarks[0]!.text).toHaveLength(300)
    expect(await get<BookmarkDetail>(`${BOOKMARKS}/${id}`, cookie)).toMatchObject({ id, text, note: 'mine' })
    for (const [content, name, assetType] of [[PNG, 'a.png', 'image'], [PDF, 'b.pdf', 'pdf']] as const) {
      const { assetId } = await uploadFile(key, content, name)
      await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType, assetId, fileName: name })
      expect((await get(BOOKMARKS, cookie)).bookmarks[0]).toMatchObject({ type: 'asset', title: name, assetId, pdf: assetType === 'pdf' })
      const file = await call(`/api/keepit/assets/${assetId}`, { cookie })
      expect(new Uint8Array(await file.arrayBuffer())).toEqual(content)
      expect(file.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect((file.headers.get('Content-Security-Policy') ?? '').includes('sandbox')).toBe(assetType === 'image')
    }
  })

  it('needs a session, and shows nobody else anything', async () => {
    const { app, key, adminCookie } = await twoUsers()
    const { id } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'secret' })
    const { assetId } = await uploadFile(key, PNG)
    const stranger = await accountSession(adminCookie, 'bob')
    expect((await get(BOOKMARKS, stranger)).bookmarks).toEqual([])
    expect((await get(`${BOOKMARKS}?q=secret`, stranger)).bookmarks).toEqual([])
    for (const [method, path] of [['GET', `${BOOKMARKS}/${id}`], ['DELETE', `${BOOKMARKS}/${id}`], ['GET', `/api/keepit/assets/${assetId}`]] as const) {
      expect((await call(path, { method, cookie: stranger })).status, path).toBe(404)
      expect((await call(path, { method })).status, path).toBe(401)
    }
    for (const path of [BOOKMARKS, '/api/keepit/import/lists', '/api/keepit/import/bookmarks']) expect((await call(path, { method: 'POST', body: {} })).status, path).toBe(401)
    expect((await call(BOOKMARKS)).status).toBe(401)
  })
})
