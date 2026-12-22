import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { failure, fileKeys, inDb, jobList, runJobs, twoUsers, uploadFile, PNG } from './testing'

const NOT_FOUND = { code: 'NOT_FOUND', message: 'Bookmark not found' }
const day = (n: number) => new Date(Date.UTC(2026, 0, n))

describe('bookmarks', () => {
  it('answers a new link in the full shape, with dates as dates', async () => {
    const { app, userId } = await twoUsers()
    const { alreadyExists, ...saved } = await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com/a', note: 'later', source: 'mobile' })
    expect(alreadyExists).toBe(false)
    expect(saved).toEqual({
      id: expect.stringMatching(/^[0-9A-Za-z]{22}$/), createdAt: expect.any(Date), modifiedAt: expect.any(Date), title: null, archived: false, favourited: false,
      taggingStatus: null, summarizationStatus: null, embeddingStatus: null, note: 'later', summary: null, source: 'mobile', userId: String(userId), tags: [], assets: [],
      content: {
        type: 'link', url: 'https://example.com/a', title: 'https://example.com/a', description: null, imageUrl: null, imageAssetId: null, screenshotAssetId: null,
        favicon: null, htmlContent: null, crawledAt: null, crawlStatus: 'pending', author: null, publisher: null, datePublished: null, dateModified: null,
      },
    })
    expect(await app.bookmarks.getBookmark.query({ bookmarkId: saved.id, includeContent: true })).toEqual(saved)
  })

  it('saves a note', async () => {
    const { app } = await twoUsers()
    const saved = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'Beli kopi', title: 'Belanja' })
    expect(saved).toMatchObject({ title: 'Belanja', content: { type: 'text', text: 'Beli kopi', sourceUrl: null } })
  })

  it('saves a known link again: on top, out of the archive, keeping what was not sent', async () => {
    const { app, other } = await twoUsers()
    const first = await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com', title: 'Mine', note: 'keep', archived: true, createdAt: day(1) })
    await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com/other', createdAt: day(2) })
    const again = await app.bookmarks.createBookmark.mutate({ type: 'link', url: ' HTTPS://EXAMPLE.com/ ', favourited: true })
    expect(again).toMatchObject({ id: first.id, alreadyExists: true, archived: false, favourited: true, title: 'Mine', note: 'keep', content: { url: 'https://example.com' } })
    expect((await app.bookmarks.getBookmarks.query({})).bookmarks.map(bookmark => bookmark.id)[0]).toBe(first.id)
    // Another user's copy is their own.
    expect((await other.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com' })).alreadyExists).toBe(false)
  })

  it('leaves a known link alone when an import brings it', async () => {
    const { app } = await twoUsers()
    const first = await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com', archived: true, createdAt: day(1) })
    const imported = await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com', title: 'New', source: 'import' })
    expect(imported).toEqual({ ...first, alreadyExists: true })
  })

  it('refuses what is not valid', async () => {
    const { app } = await twoUsers()
    const create = (input: object) => failure(app.bookmarks.createBookmark.mutate(input))
    for (const input of [
      { type: 'link', url: 'javascript:alert(1)' }, { type: 'link', url: 'example.com' }, { type: 'link' },
      { type: 'text', text: 'x'.repeat(100_001) }, { type: 'text', text: 'a', title: 'x'.repeat(1001) }, { type: 'text', text: 'a', note: 'x'.repeat(50_001) },
      { type: 'text', text: 'a', createdAt: 'yesterday' }, { type: 'asset', assetType: 'video', assetId: 'x' }, { type: 'asset', assetType: 'image' }, { type: 'other' },
    ]) expect(await create(input), JSON.stringify(input).slice(0, 60)).toMatchObject({ code: 'BAD_REQUEST' })
    expect((await app.bookmarks.getBookmarks.query({})).bookmarks).toEqual([])
  })

  it('pages through bookmarks saved at the same moment, both ways, without repeats or gaps', async () => {
    const { app } = await twoUsers()
    const ids: string[] = []
    for (let i = 0; i < 7; i++) ids.push((await app.bookmarks.createBookmark.mutate({ type: 'text', text: String(i), createdAt: day(i < 5 ? 1 : 2) })).id)
    const walk = async (sortOrder: 'asc' | 'desc') => {
      const seen: { id: string; at: number }[] = []
      for (let cursor: { createdAt: Date; id: string } | null = null; ;) {
        const page: Awaited<ReturnType<typeof app.bookmarks.getBookmarks.query>> = await app.bookmarks.getBookmarks.query({ limit: 2, cursor, sortOrder, useCursorV2: true })
        seen.push(...page.bookmarks.map(bookmark => ({ id: bookmark.id, at: bookmark.createdAt.getTime() })))
        cursor = page.nextCursor
        if (!cursor) return seen
      }
    }
    const down = await walk('desc')
    expect(down.map(bookmark => bookmark.id).sort()).toEqual([...ids].sort())
    expect(down.map(bookmark => bookmark.at)).toEqual(down.map(bookmark => bookmark.at).sort((a, b) => b - a))
    expect(await walk('asc')).toEqual([...down].reverse())
    // Exactly one full page has no next one.
    expect((await app.bookmarks.getBookmarks.query({ limit: 7 })).nextCursor).toBeNull()
  })

  it('filters by archive, favourite, tag, and list', async () => {
    const { app, other } = await twoUsers()
    const make = async (text: string, extra: object = {}) => (await app.bookmarks.createBookmark.mutate({ type: 'text', text, ...extra })).id
    const [plain, archived, favourite] = [await make('a'), await make('b', { archived: true }), await make('c', { favourited: true })]
    const { attached: [tagId] } = await app.bookmarks.updateTags.mutate({ bookmarkId: plain, attach: [{ tagName: 'one' }], detach: [] })
    const list = await app.lists.create.mutate({ name: 'L', icon: '📌' })
    await app.lists.addToList.mutate({ listId: list.id, bookmarkId: archived })
    await app.lists.addToList.mutate({ listId: list.id, bookmarkId: plain })
    const ids = async (filter: object) => (await app.bookmarks.getBookmarks.query(filter)).bookmarks.map(bookmark => bookmark.id).sort()
    expect(await ids({ archived: false })).toEqual([plain, favourite].sort())
    expect(await ids({ archived: true })).toEqual([archived])
    expect(await ids({ favourited: true })).toEqual([favourite])
    expect(await ids({ tagId })).toEqual([plain])
    expect(await ids({ listId: list.id })).toEqual([plain, archived].sort())
    expect(await ids({ listId: list.id, archived: false })).toEqual([plain])
    expect(await failure(app.bookmarks.getBookmarks.query({ listId: list.id, tagId }))).toMatchObject({ code: 'BAD_REQUEST' })
    expect((await other.bookmarks.getBookmarks.query({ tagId })).bookmarks).toEqual([])
    expect(await failure(other.bookmarks.getBookmarks.query({ listId: list.id }))).toMatchObject({ code: 'NOT_FOUND' })
  })

  it('updates only what is sent, and clears with null', async () => {
    const { app } = await twoUsers()
    const { id } = await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com/a', title: 'Old', note: 'n' })
    const updated = await app.bookmarks.updateBookmark.mutate({ bookmarkId: id, title: null, archived: true, url: 'https://example.com/b', author: 'A', datePublished: day(3) })
    expect(updated).toMatchObject({ title: null, note: 'n', archived: true, content: { url: 'https://example.com/b', author: 'A', datePublished: day(3) } })
    // The new address is what a second save finds.
    expect((await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com/b' })).id).toBe(id)
    const note = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    expect((await app.bookmarks.updateBookmark.mutate({ bookmarkId: note.id, text: 'b' })).content).toMatchObject({ text: 'b' })
    expect(await failure(app.bookmarks.updateBookmark.mutate({ bookmarkId: note.id, url: 'https://example.com' }))).toMatchObject({ code: 'BAD_REQUEST' })
    expect(await failure(app.bookmarks.updateBookmark.mutate({ bookmarkId: id, text: 'b' }))).toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('hides the bookmarks of another user in every procedure', async () => {
    const { app, other } = await twoUsers()
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'private' })
    const list = await other.lists.create.mutate({ name: 'L', icon: '📌' })
    for (const attempt of [
      () => other.bookmarks.getBookmark.query({ bookmarkId }), () => other.bookmarks.updateBookmark.mutate({ bookmarkId, title: 'x' }),
      () => other.bookmarks.deleteBookmark.mutate({ bookmarkId }), () => other.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagName: 'x' }], detach: [] }),
      () => other.bookmarks.getReadingProgress.query({ bookmarkId }), () => other.bookmarks.updateReadingProgress.mutate({ bookmarkId, readingProgressOffset: 1 }),
      () => other.highlights.create.mutate({ bookmarkId, startOffset: 0, endOffset: 1, text: 'a', note: null }), () => other.bookmarks.preserveVideo.mutate({ bookmarkId }), () => other.bookmarks.recrawlBookmark.mutate({ bookmarkId }), () => other.bookmarks.preserveOfflineCopy.mutate({ bookmarkId }),
      () => other.highlights.getForBookmark.query({ bookmarkId }), () => other.lists.getListsOfBookmark.query({ bookmarkId }), () => other.lists.addToList.mutate({ listId: list.id, bookmarkId }),
    ]) expect(await failure(attempt())).toEqual(NOT_FOUND)
    expect((await other.bookmarks.getBookmarks.query({})).bookmarks).toEqual([])
    expect((await other.tags.list.query({})).tags).toEqual([])
    await app.bookmarks.deleteBookmark.mutate({ bookmarkId })
    expect(await failure(app.bookmarks.getBookmark.query({ bookmarkId }))).toEqual(NOT_FOUND)
  })

  it('leaves nothing behind when the account is deleted', async () => {
    const { other, userId, otherId, otherKey, adminCookie } = await twoUsers()
    // The index's own, and counts for the whole server.
    const others = [...['config', 'content', 'data', 'docsize', 'idx'].map(name => `kp_search_${name}`), 'kp_render_days', 'kp_ai_days']
    const { id: bookmarkId } = await other.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com' })
    await other.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    await other.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagName: 'x' }], detach: [] })
    const list = await other.lists.create.mutate({ name: 'L', icon: '📌' })
    await other.lists.create.mutate({ name: 'Child', icon: '📌', parentId: list.id })
    await other.lists.addToList.mutate({ listId: list.id, bookmarkId })
    await inDb(sql => {
      sql.exec("INSERT INTO kp_list_members VALUES (?, ?, 'viewer', 'now')", list.id, userId)
      sql.exec("INSERT INTO kp_list_invites VALUES ('i', ?, ?, 'viewer', 'declined', 'now')", list.id, userId)
    })
    await other.highlights.create.mutate({ bookmarkId, startOffset: 0, endOffset: 1, text: 'a', note: null })
    await other.bookmarks.updateReadingProgress.mutate({ bookmarkId, readingProgressOffset: 5 })
    await inDb(sql => sql.exec("INSERT INTO kp_articles VALUES (?, 'a', 'a')", bookmarkId))
    await other.users.updateSettings.mutate({ timezone: 'Asia/Jakarta' })
    await other.prompts.create.mutate({ text: 'a', appliesTo: 'summary' })
    const { assetId } = await uploadFile(otherKey, PNG)
    const image = await other.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'image', assetId })
    await inDb(sql => sql.exec("INSERT INTO kp_asset_texts VALUES (?, 'a')", image.id))
    const counts = () => inDb(sql => {
      const tables = sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'kp\\_%' ESCAPE '\\'").toArray().filter(({ name }) => !others.includes(name))
      return Object.fromEntries(tables.map(({ name }) => [name, sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${name}`).one().n]))
    })
    const before = await counts()
    expect(Object.values(before).every(count => count > 0), JSON.stringify(before)).toBe(true)
    expect((await call(`/api/admin/users/${otherId}`, { method: 'DELETE', cookie: adminCookie })).status).toBe(200)
    expect(await fileKeys()).toEqual([])
    // What is left to do is about files that are gone already.
    expect((await jobList()).map(job => job.kind)).toEqual(['delete_object'])
    await runJobs()
    // The admin's own key stays.
    expect(await counts()).toEqual({ ...Object.fromEntries(Object.keys(before).map(name => [name, 0])), kp_api_keys: 1 })
  })
})
