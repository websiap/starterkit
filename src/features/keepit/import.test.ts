import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { call } from '../../../tests/helpers'
import { IMPORT_FREE_DAY, IMPORT_GAP_MS, type ImportedLists, type ImportResult } from './contract'
import { jobList, main, requested, runJobs, serve, twoUsers } from './testing'

const at = '2024-01-02T03:04:05.000Z'
async function start() {
  const users = await twoUsers()
  const post = <T>(path: string, body: unknown) => call(`/api/keepit/import/${path}`, { method: 'POST', cookie: users.adminCookie, body }).then(response => {
    expect(response.status).toBe(200)
    return response.json<T>()
  })
  return { ...users, lists: (lists: unknown[]) => post<ImportedLists>('lists', { lists }), bookmarks: (bookmarks: unknown[]) => post<ImportResult>('bookmarks', { bookmarks }) }
}

describe('importing lists', () => {
  it('nests them, whatever their order, and finds them again', async () => {
    const { app, lists } = await start()
    const file = [
      { ref: '0', parentRef: '1', name: 'Inner', icon: '☕', description: 'd'.repeat(600) }, { ref: '1', parentRef: null, name: 'Outer' }, { ref: '2', parentRef: null, name: 'Inner' },
      { ref: '3', parentRef: '1', name: 'Fav', query: 'is:fav' }, { ref: '4', parentRef: '1', name: 'Words', query: 'kopi' }, { ref: '5', parentRef: '4', name: 'n'.repeat(150) },
      { ref: '6', parentRef: '7', name: 'Round' }, { ref: '7', parentRef: '6', name: 'About' },
    ]
    const made = await lists(file)
    expect(made.skipped).toEqual(['Words'])
    const all = (await app.lists.list.query()).lists
    const byId = new Map(all.map(list => [list.id, list]))
    const of = (ref: string) => byId.get(made.ids[ref]!)
    expect(all).toHaveLength(7)
    expect(of('0')).toMatchObject({ name: 'Inner', icon: '☕', parentId: made.ids[1], type: 'manual' })
    expect(of('0')!.description).toHaveLength(500)
    expect(of('2')).toMatchObject({ name: 'Inner', parentId: null, icon: '📁' })
    expect(of('3')).toMatchObject({ type: 'smart', query: 'is:fav', parentId: made.ids[1] })
    // Its parent could not be made.
    expect(of('5')).toMatchObject({ name: 'n'.repeat(100), parentId: null })
    expect([of('6')!.parentId, of('7')!.parentId].filter(parent => parent === null)).toHaveLength(1)
    expect(await lists(file)).toEqual(made)
    expect((await app.lists.list.query()).lists).toHaveLength(7)
  })
})

describe('importing bookmarks', () => {
  it('keeps what the file says, and changes nothing the second time', async () => {
    const { app, lists, bookmarks } = await start()
    const { ids } = await lists([{ ref: '0', parentRef: null, name: 'Resep' }])
    const file = [
      { type: 'link', url: 'https://a.test/x', title: 'A', note: 'mine', tags: ['#kopi', 'susu', 'kopi', ' '], archived: true, createdAt: at, listIds: [ids[0]] },
      { type: 'text', text: 'Halo dunia', title: '', tags: [], archived: false, createdAt: at, listIds: [] },
      { type: 'link', url: 'javascript:alert(1)', title: 'Bad', tags: [] }, { type: 'link', url: `https://a.test/${'x'.repeat(9000)}`, tags: [] },
      { type: 'text', text: 'x'.repeat(100_001), tags: [] }, { type: 'link', url: 'https://b.test', createdAt: 'soon' },
    ]
    const refused = [{ index: 2, problem: 'address' }, { index: 3, problem: 'address' }, { index: 4, problem: 'content' }, { index: 5, problem: 'content' }]
    expect(await bookmarks(file)).toEqual({ added: 2, existing: 0, refused })
    const saved = async () => (await app.bookmarks.getBookmarks.query({})).bookmarks
    const before = await saved()
    expect(before.find(bookmark => bookmark.content.type === 'link')).toMatchObject({
      title: 'A', note: 'mine', archived: true, source: 'import', createdAt: new Date(at), tags: [{ name: 'kopi', attachedBy: 'human' }, { name: 'susu' }],
      // Not `pending`: the app would keep asking until its turn comes.
      content: { url: 'https://a.test/x', crawlStatus: 'success', crawledAt: null },
    })
    expect((await app.bookmarks.searchBookmarks.query({ text: 'halo' })).bookmarks).toHaveLength(1)
    expect((await app.bookmarks.searchBookmarks.query({ text: 'mine' })).bookmarks).toHaveLength(1)
    expect((await app.bookmarks.getBookmarks.query({ listId: ids[0] })).bookmarks).toHaveLength(1)
    expect(await bookmarks(file)).toEqual({ added: 0, existing: 2, refused })
    expect(await saved()).toEqual(before)
  })

  it('adds tags and lists to a link the user has, and to nobody else’s list', async () => {
    const { app, other, lists, bookmarks } = await start()
    const { id } = await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://a.test', title: 'Mine' })
    const theirs = await other.lists.create.mutate({ name: 'Theirs', icon: '📁' })
    const { ids } = await lists([{ ref: '0', parentRef: null, name: 'Resep' }, { ref: '1', parentRef: null, name: 'Fav', query: 'is:fav' }])
    expect(await bookmarks([{ type: 'link', url: 'https://a.test/', title: 'Theirs', note: 'no', archived: true, tags: ['kopi'], listIds: [ids[0], ids[1], theirs.id, 'none'] }])).toEqual({ added: 0, existing: 1, refused: [] })
    expect(await app.bookmarks.getBookmark.query({ bookmarkId: id })).toMatchObject({ title: 'Mine', note: null, archived: false, tags: [{ name: 'kopi' }] })
    expect((await app.lists.getListsOfBookmark.query({ bookmarkId: id })).lists.map(list => list.id)).toEqual([ids[0]])
    expect((await other.bookmarks.getBookmarks.query({ listId: theirs.id })).bookmarks).toEqual([])
    expect((await other.bookmarks.getBookmarks.query({})).bookmarks).toEqual([])
  })

  it('refuses a request that is no batch', async () => {
    const { adminCookie: cookie } = await twoUsers()
    for (const [path, body] of [['bookmarks', { bookmarks: Array(101).fill({}) }], ['bookmarks', {}], ['lists', { lists: [{ ref: '__proto__', name: 'x' }] }], ['lists', {}]] as const) {
      expect((await call(`/api/keepit/import/${path}`, { method: 'POST', cookie, body })).status).toBe(400)
    }
  })
})

describe('reading imported links', () => {
  const page = (title: string) => () => new Response(`<title>${title}</title>`, { headers: { 'Content-Type': 'text/html' } })
  const urls = ['https://a.test/', 'https://b.test/', 'https://c.test/']
  const asked = () => requested.filter(url => urls.includes(url))

  it('takes them one by one, and never makes a link saved by hand wait', async () => {
    const { app, bookmarks } = await start()
    serve(Object.fromEntries([...urls, 'https://mine.test/'].map(url => [url, page(`Read ${url}`)])))
    await bookmarks(urls.map(url => ({ type: 'link', url, title: '' })))
    expect(await jobList()).toMatchObject([{ kind: 'import', ref: 'next' }])
    await runJobs({ onlyDue: true })
    expect(asked()).toHaveLength(1)
    expect((await jobList())[0]!.run_at).toBeGreaterThan(Date.now() + IMPORT_GAP_MS - 5000)
    await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://mine.test/' })
    await runJobs({ onlyDue: true })
    expect(requested).toContain('https://mine.test/')
    expect(asked()).toHaveLength(1)
    // Saved by hand too: its turn is now.
    const waiting = urls.find(url => !asked().includes(url))!
    await app.bookmarks.createBookmark.mutate({ type: 'link', url: waiting })
    await runJobs({ onlyDue: true })
    expect(asked()).toContain(waiting)
    await runJobs()
    await runJobs()
    expect(asked().sort()).toEqual(urls)
    expect(await jobList()).toEqual([])
    expect((await app.bookmarks.getBookmarks.query({})).bookmarks.every(bookmark => bookmark.content.type === 'link' && bookmark.content.crawledAt && bookmark.content.title?.startsWith('Read'))).toBe(true)
  })

  it('gives up on one that cannot be read', async () => {
    const { app, bookmarks } = await start()
    await bookmarks([{ type: 'link', url: urls[0] }])
    await runJobs()
    await runJobs()
    expect((await app.bookmarks.getBookmarks.query({})).bookmarks[0]!.content).toMatchObject({ crawlStatus: 'failure', crawledAt: expect.any(Date) })
    expect(await jobList()).toEqual([])
  })
})

it('leaves most of the free plan’s 100 000 written rows a day', async () => {
  const { userId } = await twoUsers()
  const items = Array.from({ length: 100 }, (_, i) => ({
    bookmark: { type: 'link' as const, url: `https://a.test/${i}`, title: `Judul yang biasa saja ${i}`, source: 'import' as const }, tags: ['kopi', `t${i % 5}`], listIds: [],
  }))
  const text = Array.from({ length: 60 }, (_, i) => `<p>Paragraf ${i}: kopi tubruk diseduh dengan air panas, lalu dibiarkan sampai ampasnya turun ke dasar gelas.</p>`).join('')
  serve(Object.fromEntries(items.map(({ bookmark }) => [bookmark.url, () => new Response(`<title>Kopi</title><article>${text}</article>`, { headers: { 'Content-Type': 'text/html' } })])))
  /** Rows written meanwhile: every statement's own count. */
  const rowsOf = async (work: () => Promise<unknown>) => {
    const cursors: { rowsWritten: number }[] = []
    const restore = await runInDurableObject(main(), (_, { storage }) => {
      const prototype = Object.getPrototypeOf(storage.sql) as SqlStorage
      const { exec } = prototype
      prototype.exec = function (this: SqlStorage, ...args: Parameters<SqlStorage['exec']>) {
        const cursor = exec.apply(this, args)
        cursors.push(cursor)
        return cursor
      } as SqlStorage['exec']
      return () => { prototype.exec = exec }
    })
    try { await work() } finally { restore() }
    return cursors.reduce((sum, cursor) => sum + cursor.rowsWritten, 0)
  }
  const stored = await rowsOf(() => database(env).keepitImportBookmarks(userId, items)) / items.length
  const read = await rowsOf(async () => { for (let i = 0; i < 10; i++) await runJobs() }) / 10
  const perDay = 24 * 60 * 60 * 1000 / IMPORT_GAP_MS
  expect(read).toBeGreaterThan(5)
  expect(read * perDay).toBeLessThan(40_000)
  expect(stored * IMPORT_FREE_DAY).toBeLessThan(60_000)
})
