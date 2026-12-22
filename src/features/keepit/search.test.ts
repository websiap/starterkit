import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { dumpChunks } from '@/features/backup/dump'
import { countFilters, parseQuery } from './query'
import { ftsQuery } from './search'
import { failure, inDb, main, PDF, runJobs, serve, twoUsers, uploadFile } from './testing'

const now = new Date('2026-03-31T12:00:00Z')
const parse = (text: string) => parseQuery(text, now)
const tag = (value: string, negated = false) => ({ type: 'tag', value, negated })
const flag = (type: string, negated = false) => ({ type, negated })
const since = (at: string, negated = false) => ({ type: 'since', at: new Date(at), negated })

describe('the search language', () => {
  it.each<[string, string, unknown]>([
    ['', '', null],
    ['kopi susu', 'kopi susu', null],
    ['is:fav', '', flag('favourited')],
    ['-is:archived', '', flag('archived', true)],
    ['!is:tagged kopi', 'kopi', flag('tagged', true)],
    ['is:inlist', '', flag('inList')],
    ['is:media', '', { type: 'kind', kind: 'asset', negated: false }],
    ['has:notes', '', flag('hasNotes')],
    ['#kopi', '', tag('kopi')],
    ['tag:"to read" #x', '', { type: 'and', conditions: [tag('to read'), tag('x')] }],
    ['-list:Resep', '', { type: 'list', value: 'Resep', negated: true }],
    ['url:https://a.test/b?c=d', '', { type: 'url', value: 'https://a.test/b?c=d', negated: false }],
    ['source:mobile', '', { type: 'source', source: 'mobile', negated: false }],
    ['after:2026-01-01', '', since('2026-01-01T00:00:00Z')],
    // The whole day counts.
    ['before:2026-01-01', '', since('2026-01-02T00:00:00Z', true)],
    ['-before:2026-01-01', '', since('2026-01-02T00:00:00Z')],
    ['age:<2w', '', since('2026-03-17T12:00:00Z')],
    ['age:>1y', '', since('2025-03-31T12:00:00Z', true)],
    // From left to right: neither operator binds tighter.
    ['#a #b or #c', '', { type: 'or', conditions: [{ type: 'and', conditions: [tag('a'), tag('b')] }, tag('c')] }],
    ['#a and (#b or #c)', '', { type: 'and', conditions: [tag('a'), { type: 'or', conditions: [tag('b'), tag('c')] }] }],
    ['#a AND #b and #c', '', { type: 'and', conditions: [tag('a'), tag('b'), tag('c')] }],
    ['kopi or #a teh', 'kopi teh', tag('a')],
    // Not a filter, or not yet: text.
    ['is:unknown', 'is:unknown', null],
    ['is:toString has:constructor', 'is:toString has:constructor', null],
    ['tag:', 'tag:', null],
    ['#', '#', null],
    ['source:tv after:soon age:<9z age:>99999y', 'source:tv after:soon age:<9z age:>99999y', null],
    ['android and oregon', 'android oregon', null],
    ['and or', 'and', null],
    ['kopi and', 'kopi', null],
    ['(kopi', 'kopi', null],
    ['kopi) (', 'kopi', null],
    ['((#a', '', tag('a')],
    ['foo#bar -kopi "beli susu"', 'foo#bar -kopi "beli susu"', null],
    ['"belum selesai', '"belum selesai', null],
  ])('reads %j', (query, text, condition) => {
    expect(parse(query)).toEqual({ text, condition })
  })

  it('ends on any input', () => {
    const pieces = ['(', ')', ' ', '"', '#', 'is:', 'fav', 'and ', ' or ', '-', '!', 'tag:', 'x']
    let seed = 7
    const next = () => (seed = (seed * 16807) % 2147483647)
    for (let i = 0; i < 2000; i++) parse(Array.from({ length: 12 }, () => pieces[next() % pieces.length]).join(''))
    expect(parse('('.repeat(1000))).toEqual({ text: '', condition: null })
    expect(countFilters(parse('#a (#b or #c)').condition)).toBe(3)
  })

  it('makes full-text queries that mean only words', () => {
    expect(ftsQuery('kopi "beli susu" NOT a*b')).toBe('"kopi"* "beli susu" "NOT"* "a"* "b"*')
    expect(ftsQuery('- "" * ☕')).toBeNull()
  })
})

const URL_A = 'https://kopi.test/resep_100%'

describe('searchBookmarks', () => {
  it('finds by words in every field, the title first, and only the user\'s own', async () => {
    const { app, other, key } = await twoUsers()
    const text = async (body: string, extra: object = {}) => (await app.bookmarks.createBookmark.mutate({ type: 'text', text: body, ...extra })).id
    const inText = await text('Cara menyeduh kopi')
    const inTitle = await text('x', { title: 'Kopi' })
    const inNote = await text('y', { note: 'KÓPI pagi' })
    const tagged = await text('z')
    await app.bookmarks.updateTags.mutate({ bookmarkId: tagged, attach: [{ tagName: 'kopi' }], detach: [] })
    const { assetId } = await uploadFile(key, PDF, 'daftar kopi.pdf')
    const { id: file } = await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'pdf', assetId })
    await text('teh')
    await other.bookmarks.createBookmark.mutate({ type: 'text', text: 'kopi rahasia' })
    const ids = async (query: string, extra: object = {}) => (await app.bookmarks.searchBookmarks.query({ text: query, ...extra })).bookmarks.map(bookmark => bookmark.id)
    const found = await ids('kopi')
    expect([...found].sort()).toEqual([inText, inTitle, inNote, tagged, file].sort())
    expect(found[0]).toBe(inTitle)
    expect(await ids('kop')).toHaveLength(5)
    expect(await ids('menyeduh KOPI')).toEqual([inText])
    expect(await ids('"kopi menyeduh"')).toEqual([])
    expect(await ids('kopi teh')).toEqual([])
    // Signs that mean something to FTS5 or LIKE.
    for (const odd of ['kopi*', '"kopi', 'kopi AND', 'title:%', "'; DROP", 'NEAR(kopi', '^kopi', '{kopi}: x', 'kopi\u0000']) await ids(odd)
    expect(await ids('title:%')).toEqual([])
    expect(await ids('kopi', { sortOrder: 'asc' })).toEqual([inText, inTitle, inNote, tagged, file])
    expect(await ids('kopi', { sortOrder: 'desc' })).toEqual([file, tagged, inNote, inTitle, inText])
  })

  it('applies each filter and its opposite', async () => {
    const { app, other, key } = await twoUsers()
    const day = (n: number) => new Date(Date.UTC(2026, 0, n))
    const make = async (input: object) => (await app.bookmarks.createBookmark.mutate(input)).id
    serve({ [URL_A]: () => new Response('<title>Halaman resep</title>', { headers: { 'Content-Type': 'text/html' } }) })
    const link = await make({ type: 'link', url: URL_A, createdAt: day(1), source: 'mobile' })
    const gone = await make({ type: 'link', url: 'https://gone.test/', createdAt: day(2), archived: true })
    const note = await make({ type: 'text', text: 'a', title: 'Catatan', note: 'n', createdAt: day(3), favourited: true })
    const { assetId } = await uploadFile(key, PDF)
    const file = await make({ type: 'asset', assetType: 'pdf', assetId, sourceUrl: 'https://file.test/a.pdf', createdAt: new Date() })
    await runJobs()
    await app.bookmarks.updateTags.mutate({ bookmarkId: link, attach: [{ tagName: 'Resep' }], detach: [] })
    const list = await app.lists.create.mutate({ name: 'To read', icon: '📌' })
    await app.lists.addToList.mutate({ listId: list.id, bookmarkId: note })
    await app.highlights.create.mutate({ bookmarkId: link, startOffset: 0, endOffset: 1, text: 'H', note: null })
    // The same names of someone else change nothing.
    const { id: foreign } = await other.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    await other.bookmarks.updateTags.mutate({ bookmarkId: foreign, attach: [{ tagName: 'Resep' }], detach: [] })
    const all = [link, gone, note, file]
    const names = new Map([[link, 'link'], [gone, 'gone'], [note, 'note'], [file, 'file']])
    const ids = async (text: string) => (await app.bookmarks.searchBookmarks.query({ text, sortOrder: 'asc' })).bookmarks.map(bookmark => names.get(bookmark.id))
    const complement = (found: string[]) => all.map(id => names.get(id)!).filter(name => !found.includes(name))
    for (const [query, found, opposite] of [
      ['is:fav', ['note']], ['is:archived', ['gone']], ['is:tagged', ['link']], ['is:inlist', ['note']], ['is:link', ['link', 'gone']], ['is:text', ['note']], ['is:media', ['file']],
      ['has:notes', ['note']], ['has:highlights', ['link']], ['feed:x', []], ['#resep', ['link']], ['tag:none', []], ['list:"To read"', ['note']], ['list:none', []],
      ['title:HALAMAN', ['link']], ['title:catat', ['note']], ['source:mobile', ['link']], ['after:2026-01-02', ['gone', 'note', 'file']], ['before:2026-01-02', ['link', 'gone']], ['age:<1d', ['file']],
      // Only links are broken or whole; only what has an address can lack a part of it.
      ['is:broken', ['gone'], ['link']], ['url:resep_100%', ['link'], ['gone', 'file']], ['url:resepX', [], ['link', 'gone', 'file']], ['url:file.test', ['file'], ['link', 'gone']],
    ] as [string, string[], string[]?][]) {
      expect(await ids(query), query).toEqual(found)
      expect(await ids(`-${query}`), `-${query}`).toEqual(opposite ?? complement(found))
    }
    // Longer than LIKE takes in a Durable Object.
    for (const query of ['url:', 'title:']) expect(await ids(query + 'x'.repeat(200))).toEqual([])
    expect(await ids('(is:fav or is:archived) -is:link')).toEqual(['note'])
    expect(await ids('halaman is:link')).toEqual(['link'])
    expect(await ids('')).toEqual(['link', 'gone', 'note', 'file'])
  })

  it('pages, and refuses what it cannot do', async () => {
    const { app } = await twoUsers()
    for (let i = 0; i < 5; i++) await app.bookmarks.createBookmark.mutate({ type: 'text', text: `kopi ${i}` })
    const seen: string[] = []
    let cursor: { ver: 1; offset: number } | null = null
    do {
      const page: Awaited<ReturnType<typeof app.bookmarks.searchBookmarks.query>> = await app.bookmarks.searchBookmarks.query({ text: 'kopi', limit: 2, cursor })
      seen.push(...page.bookmarks.map(bookmark => bookmark.id))
      cursor = page.nextCursor
    } while (cursor)
    expect(new Set(seen).size).toBe(5)
    expect(seen).toHaveLength(5)
    const refused = (input: object) => failure(app.bookmarks.searchBookmarks.query(input))
    expect(await refused({ text: 'a', searchMode: 'semantic' })).toMatchObject({ code: 'BAD_REQUEST' })
    expect(await refused({ text: '#a '.repeat(31) })).toMatchObject({ code: 'BAD_REQUEST' })
    expect(await refused({ text: 'a', cursor: { ver: 1, offset: -1 } })).toMatchObject({ code: 'BAD_REQUEST' })
    // As many filters as allowed fit in one statement.
    expect((await app.bookmarks.searchBookmarks.query({ text: 'kopi ' + '-#a '.repeat(30) })).bookmarks).toHaveLength(5)
  })

  it('follows every change', async () => {
    const { app } = await twoUsers()
    serve({ [URL_A]: () => new Response('<title>Halaman</title><meta name="description" content="arabika">', { headers: { 'Content-Type': 'text/html' } }) })
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'link', url: URL_A })
    const { id: noteId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'lama' })
    const hits = async (text: string) => (await app.bookmarks.searchBookmarks.query({ text })).bookmarks.length
    expect(await hits('arabika')).toBe(0)
    await runJobs()
    expect(await hits('halaman arabika')).toBe(1)
    await app.bookmarks.updateBookmark.mutate({ bookmarkId: noteId, text: 'baru' })
    expect([await hits('lama'), await hits('baru')]).toEqual([0, 1])
    await app.bookmarks.updateBookmark.mutate({ bookmarkId, note: 'ingat', archived: true })
    expect(await hits('ingat')).toBe(1)
    await app.bookmarks.createBookmark.mutate({ type: 'link', url: URL_A, note: 'lagi' })
    expect([await hits('ingat'), await hits('lagi')]).toEqual([0, 1])
    const { attached: [tagId] } = await app.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagName: 'satu' }], detach: [] })
    expect(await hits('satu')).toBe(1)
    await app.tags.update.mutate({ tagId, name: 'dua' })
    expect([await hits('satu'), await hits('dua')]).toEqual([0, 1])
    await app.tags.delete.mutate({ tagId })
    expect(await hits('dua')).toBe(0)
    await app.bookmarks.deleteBookmark.mutate({ bookmarkId })
    expect(await hits('halaman')).toBe(0)
    expect(await inDb(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM kp_search').one().n)).toBe(1)
  })

  it('works after a backup is restored', async () => {
    const { app, key } = await twoUsers()
    await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'pertama' })
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'kopi' })
    const { assetId } = await uploadFile(key, PDF)
    await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'pdf', assetId })
    const dump = await inDb(sql => [...dumpChunks(sql, { appName: 'Keepit', username: 'owner', now })].join(''))
    const restored = await runInDurableObject(env.DB.get(env.DB.idFromName('restored')), (_, { storage }) => {
      storage.deleteAll()
      const { sql } = storage
      storage.transactionSync(() => {
        sql.exec('PRAGMA defer_foreign_keys = ON')
        sql.exec(dump.split('\n').filter(line => !['PRAGMA foreign_keys=OFF;', 'BEGIN TRANSACTION;', 'COMMIT;'].includes(line)).join('\n'))
      })
      const find = () => sql.exec<{ id: string }>("SELECT d.bookmark_id AS id FROM kp_search JOIN kp_search_docs d ON d.id = kp_search.rowid WHERE kp_search MATCH 'kopi'").toArray()
      const before = find()
      const jobs = sql.exec('SELECT * FROM kp_jobs').toArray()
      sql.exec('DELETE FROM kp_bookmarks')
      const result = { before, jobs, after: find(), deleted: sql.exec('SELECT kind FROM kp_jobs').toArray() }
      storage.deleteAll()
      return result
    })
    expect(restored).toEqual({ before: [{ id: bookmarkId }], jobs: [], after: [], deleted: [{ kind: 'delete_object' }] })
    expect(await runInDurableObject(main(), () => true)).toBe(true)
  })
})
