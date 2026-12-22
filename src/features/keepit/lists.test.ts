import { describe, expect, it } from 'vitest'
import { failure, inDb, twoUsers } from './testing'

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

  it('refuses public lists, bad names, and a parent below the list', async () => {
    const { app, other } = await twoUsers()
    const top = await app.lists.create.mutate({ name: 'Top', icon })
    const middle = await app.lists.create.mutate({ name: 'Middle', icon, parentId: top.id })
    const low = await app.lists.create.mutate({ name: 'Low', icon, parentId: middle.id })
    for (const attempt of [
      () => app.lists.create.mutate({ name: 'S', icon, query: 'is:fav' }), () => app.lists.edit.mutate({ listId: top.id, query: 'is:fav' }),
      () => app.lists.create.mutate({ name: '', icon }), () => app.lists.create.mutate({ name: 'x'.repeat(101), icon }),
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

describe('smart lists', () => {
  const smart = { icon, type: 'smart' }

  it('takes filters only', async () => {
    const { app } = await twoUsers()
    const list = await app.lists.create.mutate({ ...smart, name: 'Favourites', query: ' is:fav ' })
    expect(list).toMatchObject({ type: 'smart', query: 'is:fav' })
    for (const query of [undefined, '', '  ', 'kopi', 'is:fav kopi', 'is:nothing', '()', '#a '.repeat(31)]) {
      expect(await failure(app.lists.create.mutate({ ...smart, name: 'S', query })), String(query)).toMatchObject({ code: 'BAD_REQUEST' })
      if (query !== undefined) expect(await failure(app.lists.edit.mutate({ listId: list.id, query })), query).toMatchObject({ code: 'BAD_REQUEST' })
    }
    expect((await failure(app.lists.create.mutate({ ...smart, name: 'S', query: 'is:fav kopi' }))).message).toContain('kopi')
    expect(await app.lists.edit.mutate({ listId: list.id, query: 'is:archived' })).toEqual({ ...list, query: 'is:archived' })
    expect(await app.lists.edit.mutate({ listId: list.id, name: 'Old' })).toEqual({ ...list, query: 'is:archived', name: 'Old' })
  })

  it('holds what its query finds, in pages, and only the user\'s own', async () => {
    const { app, other } = await twoUsers()
    const save = async (title: string, input: object = {}) => (await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a', title, ...input })).id
    await save('1', { favourited: true })
    const second = await save('2', { favourited: true, archived: true })
    await save('3', { favourited: true })
    await save('4')
    await other.bookmarks.createBookmark.mutate({ type: 'text', text: 'a', favourited: true })
    const { id: listId } = await app.lists.create.mutate({ ...smart, name: 'Favourites', query: 'is:fav is:text' })
    const titles = async (query: object = {}) => {
      const page = await app.bookmarks.getBookmarks.query({ listId, ...query })
      return [page.bookmarks.map(bookmark => bookmark.title).join(''), page.nextCursor] as const
    }
    expect(await titles()).toEqual(['321', null])
    expect(await titles({ sortOrder: 'asc', archived: false })).toEqual(['13', null])
    const [first, cursor] = await titles({ limit: 2 })
    expect([first, (await titles({ limit: 2, cursor }))[0]]).toEqual(['32', '1'])
    const size = async () => (await app.lists.stats.query()).stats.get(listId)
    expect(await size()).toBe(3)
    await app.bookmarks.updateBookmark.mutate({ bookmarkId: second, favourited: false })
    expect(await size()).toBe(2)
    expect((await titles())[0]).toBe('31')
    expect(await failure(other.bookmarks.getBookmarks.query({ listId }))).toMatchObject({ code: 'NOT_FOUND' })
    // It fills itself.
    for (const call of [app.lists.addToList, app.lists.removeFromList]) expect(await failure(call.mutate({ listId, bookmarkId: second }))).toMatchObject({ code: 'BAD_REQUEST' })
    expect((await app.lists.getListsOfBookmark.query({ bookmarkId: second })).lists).toEqual([])
  })

  it('reads its query when it is opened', async () => {
    const { app } = await twoUsers()
    const { id: listId } = await app.lists.create.mutate({ ...smart, name: 'New', query: 'age:<7d' })
    await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    const count = async () => (await app.bookmarks.getBookmarks.query({ listId })).bookmarks.length
    expect(await count()).toBe(1)
    await inDb(sql => sql.exec("UPDATE kp_bookmarks SET created_at = '2020-01-01T00:00:00.000Z'"))
    expect(await count()).toBe(0)
  })

  it('may name other lists, itself included', async () => {
    const { app } = await twoUsers()
    const make = async (name: string, query: string) => (await app.lists.create.mutate({ ...smart, name, query })).id
    const save = async (title: string, input: object) => (await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a', title, ...input })).id
    await save('f', { favourited: true })
    await save('a', { archived: true })
    const loose = await save('m', {})
    const manual = await app.lists.create.mutate({ name: 'Hand', icon })
    await app.lists.addToList.mutate({ listId: manual.id, bookmarkId: loose })
    await make('Fav', 'is:fav')
    const both = await make('Both', 'list:Fav or list:Hand')
    const rest = await make('Rest', '-list:Both')
    const [one, two, self] = [await make('One', 'list:Two or is:fav'), await make('Two', 'list:One or is:archived'), await make('Self', 'list:Self')]
    const titles = async (listId: string) => (await app.bookmarks.getBookmarks.query({ listId })).bookmarks.map(bookmark => bookmark.title).join('')
    expect([await titles(both), await titles(rest), await titles(one), await titles(two), await titles(self)]).toEqual(['mf', 'a', 'af', 'af', ''])
    expect((await app.bookmarks.searchBookmarks.query({ text: 'list:Both', sortOrder: 'asc' })).bookmarks.map(bookmark => bookmark.title)).toEqual(['f', 'm'])
    // The most filters a query may have, each of the kind with the most values.
    expect(await titles(await make('Many', Array(30).fill('list:Both').join(' or ')))).toBe('mf')
  })
})
