import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { putSetting } from '@/features/settings/server'
import { database } from '@/server/db'
import { call } from '../../../tests/helpers'
import { failure, fakeAi, inDb, jobList, runJobs, twoUsers } from './testing'

let fakes: Awaited<ReturnType<typeof fakeAi>>
// The tags are not what this is about.
beforeEach(async () => {
  fakes = await fakeAi(async () => ({ choices: [{ message: { content: '{"tags":[]}' } }] }))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

const turn = (on: boolean) => inDb(sql => putSetting(sql, 'keepit.ai', on, null))
type Users = Awaited<ReturnType<typeof twoUsers>>
const note = async (app: Users['app'], text: string, more = {}) => (await app.bookmarks.createBookmark.mutate({ type: 'text', text, ...more })).id
const find = async (app: Users['app'], text: string, searchMode = 'semantic', more = {}) => app.bookmarks.searchBookmarks.query({ text, searchMode, ...more })
const texts = async (...args: Parameters<typeof find>) => (await find(...args)).bookmarks.map(bookmark => (bookmark.content as { text: string }).text)
const statusOf = (id: string) => inDb(sql => sql.exec<{ s: string | null }>('SELECT embedding_status AS s FROM kp_bookmarks WHERE id = ?', id).one().s)
/** Tags, then vectors for what that changed. */
const settle = async () => { for (let i = 0; i < 3; i++) await runJobs() }

describe('the index of meanings', () => {
  it('holds a vector for each bookmark, in its owner’s part, without the private note', async () => {
    await turn(true)
    const { app, other, userId, otherId } = await twoUsers()
    const id = await note(app, 'Resep kopi', { title: 'Kopi', note: 'catatan pribadi' })
    await app.bookmarks.updateTags.mutate({ bookmarkId: id, attach: [{ tagName: 'Minuman' }], detach: [] })
    const theirs = await note(other, 'Punya orang lain')
    await settle()
    expect([...fakes.vectors.values()].map(({ id, namespace }) => [id, namespace]).sort()).toEqual([[id, `u${userId}`], [theirs, `u${otherId}`]].sort())
    expect(fakes.embedded).toContain('title: Kopi | text: Minuman\nResep kopi')
    expect(fakes.embedded.join()).not.toContain('catatan pribadi')
    expect(await statusOf(id)).toBe('success')
    expect(await jobList()).toEqual([])
    expect(await database(env).keepitAiStatus()).toMatchObject({ unindexed: 0 })
  })

  it('takes in what was saved before the AI was on, in batches', async () => {
    const { app, adminCookie } = await twoUsers()
    for (let i = 0; i < 25; i++) await note(app, `Lama ${i}`)
    await runJobs()
    expect(await jobList()).toEqual([])
    const response = await call('/api/admin/settings/keepit-ai', { method: 'PUT', cookie: adminCookie, body: { changes: { 'keepit.ai': true } } })
    expect(response.status).toBe(200)
    expect(await jobList()).toMatchObject([{ kind: 'embed' }])
    await runJobs()
    expect(fakes.vectors.size).toBe(20)
    await runJobs()
    expect(fakes.vectors.size).toBe(25)
    expect(await jobList()).toEqual([])
  })

  it('follows changes, also one that comes while a bookmark is read', async () => {
    await turn(true)
    const { app } = await twoUsers()
    const bookmarkId = await note(app, 'Tentang teh')
    await settle()
    fakes.upsert.mockImplementationOnce(async () => { await app.bookmarks.updateBookmark.mutate({ bookmarkId, text: 'Tentang gula' }) })
    await app.bookmarks.updateBookmark.mutate({ bookmarkId, text: 'Tentang kopi' })
    expect(await statusOf(bookmarkId)).toBeNull()
    await runJobs()
    expect(await statusOf(bookmarkId)).toBeNull()
    await runJobs()
    expect(await statusOf(bookmarkId)).toBe('success')
    expect(fakes.embedded.at(-1)).toContain('gula')
    // Nothing that is searched changed.
    await app.bookmarks.updateBookmark.mutate({ bookmarkId, favourited: true })
    expect(await jobList()).toEqual([])
  })

  it('forgets deleted bookmarks and accounts', async () => {
    await turn(true)
    const { app, other, otherId, adminCookie } = await twoUsers()
    const bookmarkId = await note(app, 'Satu')
    await note(other, 'Dua')
    await settle()
    expect(fakes.vectors.size).toBe(2)
    await app.bookmarks.deleteBookmark.mutate({ bookmarkId })
    expect((await call(`/api/admin/users/${otherId}`, { method: 'DELETE', cookie: adminCookie })).status).toBeLessThan(300)
    // Never indexed: nothing to delete.
    await app.bookmarks.deleteBookmark.mutate({ bookmarkId: await note(app, 'Tiga') })
    expect((await jobList()).filter(job => job.kind === 'delete_vector')).toHaveLength(2)
    await settle()
    expect(fakes.vectors.size).toBe(0)
    expect(await jobList()).toEqual([])
  })

  it('tries again when a service fails, and tomorrow when the neurons are used up', async () => {
    await turn(true)
    const { app } = await twoUsers()
    const id = await note(app, 'Kopi')
    await runJobs()
    await app.bookmarks.updateBookmark.mutate({ bookmarkId: id, title: 'Judul' })
    fakes.upsert.mockRejectedValueOnce(new Error('no index'))
    const wait = async () => (await jobList()).find(job => job.kind === 'embed')!.run_at - Date.now()
    await runJobs()
    expect(await wait()).toBeGreaterThan(20_000)
    expect(await database(env).keepitAiStatus()).toMatchObject({ error: 'Vectorize: no index', unindexed: 1 })
    fakes.embedding.mockRejectedValueOnce(new Error('3036: You have used up your daily free allocation'))
    await runJobs()
    await runJobs()
    expect((await jobList()).find(job => job.kind === 'embed')!.run_at % 86_400_000).toBe(0)
    await inDb(sql => sql.exec('DELETE FROM kp_ai_days'))
    await runJobs()
    expect(await statusOf(id)).toBe('success')
  })

  it('is built again on request, and rests while the AI is off', async () => {
    await turn(true)
    const { app, adminCookie } = await twoUsers()
    await note(app, 'Kopi')
    await settle()
    fakes.vectors.clear()
    const rebuild = () => call('/api/admin/keepit/ai', { method: 'POST', cookie: adminCookie, body: { action: 'rebuild' } })
    expect(await (await rebuild()).json()).toMatchObject({ unindexed: 1 })
    await runJobs()
    expect(fakes.vectors.size).toBe(1)
    await turn(false)
    expect((await rebuild()).status).toBe(400)
    await note(app, 'Teh')
    await settle()
    expect(fakes.vectors.size).toBe(1)
    expect(await jobList()).toEqual([])
  })
})

describe('searching by meaning', () => {
  it('finds what shares no word, of the caller only, the closest first', async () => {
    await turn(true)
    const { app, other } = await twoUsers()
    expect((await app.config.clientConfig.query()).search.semanticSearchEnabled).toBe(true)
    await note(app, 'kopi')
    await note(app, 'kopi susu')
    await note(app, 'pencetak rusak')
    await note(other, 'kopi orang lain')
    await settle()
    expect(await texts(app, 'coffee', 'fts')).toEqual([])
    expect(await texts(app, 'coffee')).toEqual(['kopi', 'kopi susu'])
    expect(await texts(app, 'mobil')).toEqual([])
    expect(fakes.embedded).toContain('task: search result | query: coffee')
  })

  it('applies filters, and pages through one order', async () => {
    await turn(true)
    const { app } = await twoUsers()
    const first = await note(app, 'kopi')
    await note(app, 'kopi susu')
    await note(app, 'kopi susu gula')
    await app.bookmarks.updateBookmark.mutate({ bookmarkId: first, favourited: true })
    await settle()
    expect(await texts(app, 'coffee is:fav')).toEqual(['kopi'])
    fakes.embedding.mockClear()
    const page = await find(app, 'coffee latte', 'semantic', { limit: 2 })
    expect(page.bookmarks).toHaveLength(2)
    const next = await find(app, 'coffee latte', 'semantic', { limit: 2, cursor: page.nextCursor })
    expect(next.bookmarks).toHaveLength(1)
    expect(next.nextCursor).toBeNull()
    expect(new Set([...page.bookmarks, ...next.bookmarks].map(bookmark => bookmark.id)).size).toBe(3)
    // The question is embedded once.
    expect(fakes.embedding).toHaveBeenCalledTimes(1)
  })

  it('fuses both, and pages through that', async () => {
    await turn(true)
    const { app } = await twoUsers()
    await note(app, 'coffee dan banyak kata lain yang tidak ada hubungannya sama sekali dengan minuman hangat itu')
    await note(app, 'kopi')
    await note(app, 'coffee')
    await settle()
    const all = await texts(app, 'coffee', 'hybrid')
    expect(all[0]).toBe('coffee')
    expect(all).toHaveLength(3)
    const page = await find(app, 'coffee', 'hybrid', { limit: 2 })
    const next = await find(app, 'coffee', 'hybrid', { limit: 2, cursor: page.nextCursor })
    expect([...page.bookmarks, ...next.bookmarks].map(bookmark => (bookmark.content as { text: string }).text)).toEqual(all)
  })

  it('skips a vector whose bookmark is gone', async () => {
    await turn(true)
    const { app, userId } = await twoUsers()
    await note(app, 'kopi')
    await settle()
    const [vector] = fakes.vectors.values()
    fakes.vectors.set('gone', { ...vector!, id: 'gone', namespace: `u${userId}` })
    expect(await texts(app, 'coffee')).toEqual(['kopi'])
  })

  it('falls back to words, or says so, when it cannot', async () => {
    const { app } = await twoUsers()
    await note(app, 'kopi')
    const code = async (...args: Parameters<typeof find>) => (await failure(find(...args))).code
    expect(await code(app, 'kopi')).toBe('BAD_REQUEST')
    await turn(true)
    await settle()
    expect(await code(app, 'is:fav')).toBe('BAD_REQUEST')
    expect(await code(app, 'kopi', 'semantic', { sortOrder: 'asc' })).toBe('BAD_REQUEST')
    expect((await find(app, '-is:fav', 'hybrid')).bookmarks).toHaveLength(1)
    fakes.query.mockRejectedValue(new Error('down'))
    expect(await code(app, 'kopi')).toBe('BAD_GATEWAY')
    expect(await texts(app, 'kopi', 'hybrid')).toEqual(['kopi'])
  })
})
