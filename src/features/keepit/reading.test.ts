import { describe, expect, it } from 'vitest'
import { failure, twoUsers } from './testing'

async function link() {
  const { app, other } = await twoUsers()
  const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://site.test/a' })
  return { app, other, bookmarkId }
}

describe('reading progress', () => {
  it('is kept, replaced, and dropped with the address it is about', async () => {
    const { app, bookmarkId } = await link()
    const read = () => app.bookmarks.getReadingProgress.query({ bookmarkId })
    expect(await read()).toEqual({ readingProgressOffset: null, readingProgressAnchor: null, readingProgressPercent: null })
    const first = { readingProgressOffset: 120, readingProgressAnchor: 'Kopi pagi', readingProgressPercent: 40 }
    await app.bookmarks.updateReadingProgress.mutate({ bookmarkId, ...first })
    expect(await read()).toEqual(first)
    await app.bookmarks.updateReadingProgress.mutate({ bookmarkId, readingProgressOffset: 0 })
    expect(await read()).toEqual({ readingProgressOffset: 0, readingProgressAnchor: null, readingProgressPercent: null })
    await app.bookmarks.updateBookmark.mutate({ bookmarkId, url: 'https://site.test/b' })
    expect((await read()).readingProgressOffset).toBeNull()
  })

  it('refuses what is no place in an article', async () => {
    const { app, bookmarkId } = await link()
    const { id: note } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    for (const input of [{ bookmarkId: note, readingProgressOffset: 1 }, { bookmarkId }, { bookmarkId, readingProgressOffset: -1 }, { bookmarkId, readingProgressOffset: 1.5 },
      { bookmarkId, readingProgressOffset: 1, readingProgressPercent: 101 }, { bookmarkId, readingProgressOffset: 1, readingProgressAnchor: 'x'.repeat(201) }]) {
      expect(await failure(app.bookmarks.updateReadingProgress.mutate(input)), JSON.stringify(input)).toMatchObject({ code: 'BAD_REQUEST' })
    }
  })
})

describe('highlights', () => {
  const passage = { startOffset: 3, endOffset: 9, text: 'kopi', prefix: 'a ', suffix: ' b', note: null }

  it('makes, changes, and deletes', async () => {
    const { app, bookmarkId } = await link()
    const made = await app.highlights.create.mutate({ bookmarkId, ...passage })
    expect(made).toEqual({ ...passage, id: expect.any(String), bookmarkId, userId: expect.any(String), color: 'yellow', createdAt: expect.any(Date) })
    expect((await app.users.stats.query()).numHighlights).toBe(1)
    expect(await app.highlights.update.mutate({ highlightId: made.id, note: 'n' })).toEqual({ ...made, note: 'n' })
    expect(await app.highlights.update.mutate({ highlightId: made.id, color: 'red' })).toEqual({ ...made, note: 'n', color: 'red' })
    const changed = await app.highlights.update.mutate({ highlightId: made.id, note: null })
    expect(changed).toEqual({ ...made, color: 'red' })
    expect(await app.highlights.getForBookmark.query({ bookmarkId })).toEqual({ highlights: [changed] })
    expect(await app.highlights.delete.mutate({ highlightId: made.id })).toEqual(changed)
    expect(await app.highlights.getForBookmark.query({ bookmarkId })).toEqual({ highlights: [] })
    expect(await failure(app.highlights.delete.mutate({ highlightId: made.id }))).toMatchObject({ code: 'NOT_FOUND' })
    for (const input of [{ color: 'pink' }, { startOffset: -1 }, { startOffset: 10 }, { text: 5 }, { note: 'x'.repeat(50_001) }]) {
      expect(await failure(app.highlights.create.mutate({ bookmarkId, ...passage, ...input })), JSON.stringify(input).slice(0, 50)).toMatchObject({ code: 'BAD_REQUEST' })
    }
  })

  it('lists all of them in pages, by colour, with their bookmark', async () => {
    const { app, bookmarkId } = await link()
    const { id: note } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a', title: 'Catatan' })
    for (const [text, color, id] of [['1', 'red', bookmarkId], ['2', 'blue', note], ['3', 'red', bookmarkId]] as const) await app.highlights.create.mutate({ ...passage, bookmarkId: id, text, color })
    const seen: unknown[] = []
    let cursor: unknown = null
    do {
      const page = await app.highlights.getAll.query({ limit: 1, cursor })
      seen.push(...page.highlights.map(highlight => highlight.text))
      cursor = page.nextCursor
    } while (cursor)
    expect([...seen].sort()).toEqual(['1', '2', '3'])
    const all = (await app.highlights.getAll.query()).highlights
    expect(all.map(highlight => highlight.text)).toEqual(seen)
    expect(all.find(highlight => highlight.text === '2')!.bookmark).toEqual({ title: 'Catatan', url: null })
    expect(all.find(highlight => highlight.text === '1')!.bookmark).toEqual({ title: 'https://site.test/a', url: 'https://site.test/a' })
    expect((await app.highlights.getAll.query({ color: 'red' })).highlights).toHaveLength(2)
    await app.bookmarks.deleteBookmark.mutate({ bookmarkId })
    expect((await app.highlights.getAll.query()).highlights).toHaveLength(1)
  })

  it('hides those of another user', async () => {
    const { app, other, bookmarkId } = await link()
    const { id: highlightId } = await app.highlights.create.mutate({ bookmarkId, ...passage })
    expect((await other.highlights.getAll.query()).highlights).toEqual([])
    for (const attempt of [() => other.highlights.update.mutate({ highlightId, note: 'x' }), () => other.highlights.delete.mutate({ highlightId })]) {
      expect(await failure(attempt())).toMatchObject({ code: 'NOT_FOUND' })
    }
  })
})
