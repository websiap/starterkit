import { describe, expect, it } from 'vitest'
import { failure, twoUsers } from './testing'

const icon = '📌'

describe('lists', () => {
  it('makes, edits, and lists', async () => {
    const { app } = await twoUsers()
    const parent = await app.lists.create.mutate({ name: 'Parent', icon })
    expect(parent).toEqual({ id: expect.any(String), name: 'Parent', description: null, icon, parentId: null, type: 'manual', query: null, public: false, hasCollaborators: false, userRole: 'owner' })
    const child = await app.lists.create.mutate({ name: 'Child', description: 'd', icon, parentId: parent.id })
    expect(await app.lists.edit.mutate({ listId: child.id, name: 'Renamed', public: false })).toEqual({ ...child, name: 'Renamed' })
    expect(await app.lists.edit.mutate({ listId: child.id, parentId: null, description: null })).toMatchObject({ parentId: null, description: null })
    expect((await app.lists.list.query()).lists.map(list => list.name).sort()).toEqual(['Parent', 'Renamed'])
  })

  it('refuses smart and public lists, bad names, and a parent below the list', async () => {
    const { app, other } = await twoUsers()
    const top = await app.lists.create.mutate({ name: 'Top', icon })
    const middle = await app.lists.create.mutate({ name: 'Middle', icon, parentId: top.id })
    const low = await app.lists.create.mutate({ name: 'Low', icon, parentId: middle.id })
    for (const attempt of [
      () => app.lists.create.mutate({ name: 'S', icon, type: 'smart', query: 'is:fav' }), () => app.lists.create.mutate({ name: '', icon }), () => app.lists.create.mutate({ name: 'x'.repeat(101), icon }),
      () => app.lists.edit.mutate({ listId: top.id, public: true }), () => app.lists.edit.mutate({ listId: top.id, parentId: low.id }), () => app.lists.edit.mutate({ listId: top.id, parentId: top.id }),
      () => other.lists.create.mutate({ name: 'S', icon, parentId: top.id }),
    ]) expect(await failure(attempt())).toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('holds bookmarks, and tells how many as a Map', async () => {
    const { app } = await twoUsers()
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    const [full, empty] = [await app.lists.create.mutate({ name: 'Full', icon }), await app.lists.create.mutate({ name: 'Empty', icon })]
    await app.lists.addToList.mutate({ listId: full.id, bookmarkId })
    await app.lists.addToList.mutate({ listId: full.id, bookmarkId })
    expect((await app.lists.stats.query()).stats).toEqual(new Map([[full.id, 1], [empty.id, 0]]))
    expect((await app.lists.getListsOfBookmark.query({ bookmarkId })).lists).toEqual([full])
    await app.lists.removeFromList.mutate({ listId: full.id, bookmarkId })
    expect(await failure(app.lists.removeFromList.mutate({ listId: full.id, bookmarkId }))).toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('deletes a list alone or with those inside it, never the bookmarks', async () => {
    const { app } = await twoUsers()
    const tree = async () => {
      const top = await app.lists.create.mutate({ name: 'Top', icon })
      const middle = await app.lists.create.mutate({ name: 'Middle', icon, parentId: top.id })
      await app.lists.create.mutate({ name: 'Low', icon, parentId: middle.id })
      return top.id
    }
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    const first = await tree()
    await app.lists.addToList.mutate({ listId: first, bookmarkId })
    await app.lists.delete.mutate({ listId: first, deleteChildren: true })
    expect((await app.lists.list.query()).lists).toEqual([])
    expect((await app.bookmarks.getBookmark.query({ bookmarkId })).id).toBe(bookmarkId)
    await app.lists.delete.mutate({ listId: await tree() })
    const left = (await app.lists.list.query()).lists
    expect(left.map(list => [list.name, list.parentId === null]).sort()).toEqual([['Low', false], ['Middle', true]])
  })

  it('hides the lists of another user in every procedure', async () => {
    const { app, other } = await twoUsers()
    const { id: listId } = await app.lists.create.mutate({ name: 'Mine', icon })
    const { id: bookmarkId } = await other.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    for (const attempt of [
      () => other.lists.get.query({ listId }), () => other.lists.edit.mutate({ listId, name: 'x' }), () => other.lists.delete.mutate({ listId }),
      () => other.lists.addToList.mutate({ listId, bookmarkId }), () => other.lists.removeFromList.mutate({ listId, bookmarkId }), () => other.lists.getCollaborators.query({ listId }),
    ]) expect(await failure(attempt())).toEqual({ code: 'NOT_FOUND', message: 'List not found' })
    expect((await other.lists.list.query()).lists).toEqual([])
    expect((await other.lists.stats.query()).stats).toEqual(new Map())
    expect((await app.lists.get.query({ listId })).name).toBe('Mine')
  })
})
