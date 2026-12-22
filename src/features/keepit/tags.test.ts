import { describe, expect, it } from 'vitest'
import { failure, twoUsers } from './testing'

describe('tags', () => {
  it('attaches and detaches by name or id, once each, without the leading #', async () => {
    const { app } = await twoUsers()
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    const update = (attach: object[], detach: object[] = []) => app.bookmarks.updateTags.mutate({ bookmarkId, attach, detach })
    const { attached } = await update([{ tagName: ' #kopi ' }, { tagName: 'kopi' }, { tagName: 'teh', attachedBy: 'ai' }])
    expect(attached).toHaveLength(2)
    expect((await app.bookmarks.getBookmark.query({ bookmarkId })).tags).toEqual([{ id: attached[0], name: 'kopi', attachedBy: 'human' }, { id: attached[1], name: 'teh', attachedBy: 'ai' }])
    expect(await update([{ tagId: 'gone' }], [{ tagName: '#kopi' }, { tagId: attached[1] }, { tagName: 'never' }])).toEqual({ attached: [], detached: attached })
    expect((await app.bookmarks.getBookmark.query({ bookmarkId })).tags).toEqual([])
    expect(await failure(update([{}]))).toMatchObject({ code: 'BAD_REQUEST' })
    expect(await failure(update([{ tagName: '#' }]))).toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('lists with counts, order, filters, and pages', async () => {
    const { app } = await twoUsers()
    const attach = async (...tags: { tagName: string; attachedBy?: 'ai' }[]) => {
      const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
      await app.bookmarks.updateTags.mutate({ bookmarkId, attach: tags, detach: [] })
    }
    await attach({ tagName: 'Java' }, { tagName: 'javascript' })
    await attach({ tagName: 'javascript', attachedBy: 'ai' }, { tagName: 'my java', attachedBy: 'ai' })
    const unused = await app.tags.create.mutate({ name: '#100%' })
    const names = async (query: object) => (await app.tags.list.query(query)).tags.map(tag => tag.name)
    expect((await app.tags.list.query({ limit: 1 }))).toEqual({
      tags: [{ id: expect.any(String), name: 'javascript', numBookmarks: 2, numBookmarksByAttachedType: { ai: 1, human: 1 } }], nextCursor: { page: 1 },
    })
    expect(await names({ sortBy: 'name' })).toEqual(['100%', 'Java', 'javascript', 'my java'])
    expect(await names({ sortBy: 'name', limit: 3, cursor: { page: 1 } })).toEqual(['my java'])
    expect(await names({ sortBy: 'relevance', nameContains: 'JAVA' })).toEqual(['Java', 'javascript', 'my java'])
    expect(await names({ nameContains: '%' })).toEqual(['100%'])
    expect(await names({ attachedBy: 'ai' })).toEqual(['my java'])
    expect(await names({ attachedBy: 'none' })).toEqual(['100%'])
    expect(await names({ attachedBy: 'human' })).toEqual(['javascript', 'Java'])
    expect(await names({ ids: [unused.id] })).toEqual(['100%'])
    expect(await failure(app.tags.list.query({ sortBy: 'relevance' }))).toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('renames and deletes, and keeps names unique per user', async () => {
    const { app, other } = await twoUsers()
    const [one, two] = [await app.tags.create.mutate({ name: 'one' }), await app.tags.create.mutate({ name: 'two' })]
    expect(await failure(app.tags.create.mutate({ name: '#one' }))).toMatchObject({ code: 'BAD_REQUEST' })
    expect(await failure(app.tags.update.mutate({ tagId: two.id, name: 'one' }))).toMatchObject({ code: 'BAD_REQUEST' })
    expect(await app.tags.update.mutate({ tagId: two.id, name: 'three' })).toEqual({ id: two.id, name: 'three' })
    expect((await other.tags.create.mutate({ name: 'one' })).id).not.toBe(one.id)
    await app.tags.delete.mutate({ tagId: one.id })
    expect(await failure(app.tags.get.query({ tagId: one.id }))).toMatchObject({ code: 'NOT_FOUND' })
  })

  it('hides the tags of another user', async () => {
    const { app, other } = await twoUsers()
    const { id: tagId } = await app.tags.create.mutate({ name: 'mine' })
    const { id: bookmarkId } = await other.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    for (const attempt of [() => other.tags.get.query({ tagId }), () => other.tags.update.mutate({ tagId, name: 'x' }), () => other.tags.delete.mutate({ tagId })]) {
      expect(await failure(attempt())).toEqual({ code: 'NOT_FOUND', message: 'Tag not found' })
    }
    expect(await other.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagId }], detach: [] })).toEqual({ attached: [], detached: [] })
    expect((await other.tags.list.query({ ids: [tagId] })).tags).toEqual([])
    expect((await app.tags.get.query({ tagId })).name).toBe('mine')
  })
})
