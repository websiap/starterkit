import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ORIGIN, accountSession, call } from '../../../tests/helpers'
import { appClient, failure, getFile, inDb, keyOf, PDF, PNG, twoUsers, uploadFile } from './testing'

const icon = '📌'
const ALICE = 'alice@example.test'
type App = ReturnType<typeof appClient>

/** The owner (`app`), `alice` (`other`), and `bob`, all accounts of this server. */
async function threeUsers() {
  const two = await twoUsers()
  const bobCookie = await accountSession(two.adminCookie, 'bob')
  const { user } = await (await call('/api/auth/me', { cookie: bobCookie })).json<{ user: { id: number } }>()
  const bobKey = await keyOf(user.id)
  return { ...two, bob: appClient(bobKey), bobKey, bobId: user.id, bobCookie }
}
const save = async (app: App, title: string, input: object = {}) => (await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a', title, ...input })).id
const makeList = async (app: App, name = 'Shared', input: object = {}) => (await app.lists.create.mutate({ name, icon, ...input })).id
async function share(owner: App, member: App, listId: string, role: string, email = ALICE) {
  const { invitationId } = await owner.lists.addCollaborator.mutate({ listId, email, role })
  await member.lists.acceptInvitation.mutate({ invitationId })
}
const titles = async (app: App, query: object) => (await app.bookmarks.getBookmarks.query({ sortOrder: 'asc', ...query })).bookmarks.map(bookmark => bookmark.title).join('')
const codes = async (attempts: (() => Promise<unknown>)[]) => {
  const found = []
  for (const attempt of attempts) found.push((await failure(attempt())).code)
  return found
}

describe('invitations', () => {
  it('are shown to the invited person, who accepts', async () => {
    const { app, other, userId, otherId } = await twoUsers()
    const parentId = await makeList(app, 'Parent')
    const listId = await makeList(app, 'Shared', { parentId, description: 'd' })
    const { invitationId } = await app.lists.addCollaborator.mutate({ listId, email: ' Alice@Example.test ', role: 'editor' })
    expect(await other.lists.getPendingInvitations.query()).toEqual([{
      id: invitationId, listId, role: 'editor', invitedAt: expect.any(Date),
      list: { id: listId, name: 'Shared', icon, description: 'd', owner: { id: String(userId), name: expect.any(String), email: expect.stringContaining('@') } },
    }])
    expect(await app.lists.getPendingInvitations.query()).toEqual([])
    // An invitation is not access yet.
    expect((await other.lists.list.query()).lists).toEqual([])
    expect(await failure(other.lists.get.query({ listId }))).toMatchObject({ code: 'NOT_FOUND' })
    expect((await app.lists.get.query({ listId })).hasCollaborators).toBe(false)
    expect((await app.lists.getCollaborators.query({ listId })).collaborators).toEqual([{
      id: invitationId, userId: String(otherId), role: 'editor', status: 'pending', addedAt: expect.any(Date), invitedAt: expect.any(Date),
      user: { id: String(otherId), name: 'Invited', email: ALICE, image: null },
    }])

    await other.lists.acceptInvitation.mutate({ invitationId })
    expect(await other.lists.getPendingInvitations.query()).toEqual([])
    const shared = { id: listId, name: 'Shared', description: 'd', icon, parentId: null, type: 'manual', query: null, public: false, hasCollaborators: true, userRole: 'editor' }
    expect((await other.lists.list.query()).lists).toEqual([shared])
    expect(await other.lists.get.query({ listId })).toEqual(shared)
    expect(await app.lists.get.query({ listId })).toEqual({ ...shared, parentId, userRole: 'owner' })
    expect(await failure(other.lists.acceptInvitation.mutate({ invitationId }))).toEqual({ code: 'NOT_FOUND', message: 'Invitation not found' })
  })

  it('show emails to the owner only', async () => {
    const { app, other, bob } = await threeUsers()
    const listId = await makeList(app)
    await share(app, other, listId, 'viewer')
    await app.lists.addCollaborator.mutate({ listId, email: 'bob@example.test', role: 'viewer' })
    const seen = await other.lists.getCollaborators.query({ listId })
    expect(JSON.stringify(seen)).not.toContain('@')
    expect(seen).toMatchObject({ owner: { email: null }, collaborators: [{ status: 'accepted', user: { name: 'alice', email: null } }] })
    expect(seen.collaborators).toHaveLength(1)
    const own = await app.lists.getCollaborators.query({ listId })
    expect(own.collaborators.map(({ status, user }) => [status, user.email])).toEqual([['accepted', ALICE], ['pending', 'bob@example.test']])
    expect(own.owner.email).toContain('@')
    expect(await failure(bob.lists.getCollaborators.query({ listId }))).toMatchObject({ code: 'NOT_FOUND' })
  })

  it('can be declined, sent again, and taken back', async () => {
    const { app, other, bob } = await threeUsers()
    const listId = await makeList(app)
    const send = (role: string) => app.lists.addCollaborator.mutate({ listId, email: ALICE, role })
    const { invitationId } = await send('viewer')
    expect(await failure(send('editor'))).toMatchObject({ code: 'BAD_REQUEST' })
    // Each side has its own part, and a stranger none.
    expect(await codes([
      () => app.lists.acceptInvitation.mutate({ invitationId }), () => app.lists.declineInvitation.mutate({ invitationId }), () => other.lists.revokeInvitation.mutate({ invitationId }),
      () => bob.lists.acceptInvitation.mutate({ invitationId }), () => bob.lists.declineInvitation.mutate({ invitationId }), () => bob.lists.revokeInvitation.mutate({ invitationId }),
    ])).toEqual(['FORBIDDEN', 'FORBIDDEN', 'FORBIDDEN', 'NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND'])
    await other.lists.declineInvitation.mutate({ invitationId })
    expect(await other.lists.getPendingInvitations.query()).toEqual([])
    expect((await app.lists.getCollaborators.query({ listId })).collaborators).toMatchObject([{ status: 'declined' }])
    expect(await codes([() => other.lists.acceptInvitation.mutate({ invitationId }), () => other.lists.get.query({ listId })])).toEqual(['BAD_REQUEST', 'NOT_FOUND'])
    expect(await send('editor')).toEqual({ invitationId })
    expect(await other.lists.getPendingInvitations.query()).toMatchObject([{ role: 'editor' }])
    await app.lists.revokeInvitation.mutate({ invitationId })
    expect(await failure(other.lists.acceptInvitation.mutate({ invitationId }))).toMatchObject({ code: 'NOT_FOUND' })
    expect((await app.lists.getCollaborators.query({ listId })).collaborators).toEqual([])
  })

  it('refuse the owner, a member, a stranger, a bad role, and a smart list', async () => {
    const { app, other, bobId } = await threeUsers()
    const listId = await makeList(app)
    const smart = await makeList(app, 'Smart', { type: 'smart', query: 'is:fav' })
    const { email } = await app.users.whoami.query()
    await share(app, other, listId, 'viewer')
    await inDb(sql => sql.exec('UPDATE users SET active = 0 WHERE id = ?', bobId))
    const send = (input: object) => () => app.lists.addCollaborator.mutate({ listId, email: ALICE, role: 'viewer', ...input })
    expect(await codes([send({ email }), send({}), send({ listId: smart }), send({ role: 'owner' }), send({ email: '' }), send({ email: 'nobody@example.test' }), send({ email: 'nobody' }), send({ email: 'bob@example.test' })]))
      .toEqual([...Array(5).fill('BAD_REQUEST'), ...Array(3).fill('NOT_FOUND')])
  })

  it('are limited, so they cannot be used to look for accounts', async () => {
    const { app, other } = await twoUsers()
    const [listId, mine] = [await makeList(app), await makeList(other)]
    const guess = (from: App, id: string) => failure(from.lists.addCollaborator.mutate({ listId: id, email: 'nobody@example.test', role: 'viewer' }))
    for (let i = 0; i < 20; i++) expect((await guess(app, listId)).code).toBe('NOT_FOUND')
    expect((await guess(app, listId)).code).toBe('TOO_MANY_REQUESTS')
    expect((await guess(other, mine)).code).toBe('NOT_FOUND')
  })
})

describe('members', () => {
  it('may do what their role allows', async () => {
    const { app, other, bob, otherId } = await threeUsers()
    const listId = await makeList(app)
    const first = await save(app, 'o')
    await app.lists.addToList.mutate({ listId, bookmarkId: first })
    const [alices, bobs] = [await save(other, 'a'), await save(bob, 'b')]
    const manage = (from: App) => [
      () => from.lists.edit.mutate({ listId, name: 'x' }), () => from.lists.delete.mutate({ listId }),
      () => from.lists.addCollaborator.mutate({ listId, email: 'bob@example.test', role: 'viewer' }),
      () => from.lists.updateCollaboratorRole.mutate({ listId, userId: String(otherId), role: 'editor' }),
      () => from.lists.removeCollaborator.mutate({ listId, userId: String(otherId) }),
    ]
    await share(app, other, listId, 'viewer')
    expect(await codes([...manage(other), () => other.lists.addToList.mutate({ listId, bookmarkId: alices }), () => other.lists.removeFromList.mutate({ listId, bookmarkId: first })])).toEqual(Array(7).fill('FORBIDDEN'))
    expect(await codes([
      ...manage(bob), () => bob.lists.addToList.mutate({ listId, bookmarkId: bobs }), () => bob.lists.removeFromList.mutate({ listId, bookmarkId: first }),
      () => bob.lists.leaveList.mutate({ listId }), () => bob.bookmarks.getBookmarks.query({ listId }),
    ])).toEqual(Array(9).fill('NOT_FOUND'))

    await app.lists.updateCollaboratorRole.mutate({ listId, userId: String(otherId), role: 'editor' })
    expect((await other.lists.get.query({ listId })).userRole).toBe('editor')
    expect(await codes(manage(other))).toEqual(Array(5).fill('FORBIDDEN'))
    await other.lists.addToList.mutate({ listId, bookmarkId: alices })
    expect([await titles(app, { listId }), await titles(other, { listId })]).toEqual(['oa', 'oa'])
    expect((await other.lists.stats.query()).stats).toEqual(new Map([[listId, 2]]))
    expect((await other.lists.getListsOfBookmark.query({ bookmarkId: alices })).lists).toMatchObject([{ id: listId, userRole: 'editor' }])
    // Only one's own goes in; anybody's comes out.
    expect(await codes([() => other.lists.addToList.mutate({ listId, bookmarkId: first }), () => other.lists.addToList.mutate({ listId, bookmarkId: bobs }), () => app.lists.addToList.mutate({ listId, bookmarkId: alices })]))
      .toEqual(['FORBIDDEN', 'NOT_FOUND', 'FORBIDDEN'])
    await other.lists.removeFromList.mutate({ listId, bookmarkId: first })
    await app.lists.removeFromList.mutate({ listId, bookmarkId: alices })
    expect(await titles(app, { listId })).toBe('')
    expect(await codes([
      () => app.lists.leaveList.mutate({ listId }), () => app.lists.updateCollaboratorRole.mutate({ listId, userId: '999', role: 'viewer' }), () => app.lists.removeCollaborator.mutate({ listId, userId: 'x' }),
    ])).toEqual(['BAD_REQUEST', 'NOT_FOUND', 'NOT_FOUND'])
  })

  it('see the bookmarks of others without what is private, and cannot change them', async () => {
    const { app, other, bob } = await threeUsers()
    const listId = await makeList(app)
    const bookmarkId = (await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com/', title: 'o', note: 'secret', archived: true, favourited: true })).id
    await app.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagName: 'news' }], detach: [] })
    await app.lists.addToList.mutate({ listId, bookmarkId })
    await inDb(sql => sql.exec("INSERT INTO kp_articles (bookmark_id, html, text) VALUES (?, '<p>Article</p>', 'Article')", bookmarkId))
    const mark = { bookmarkId, startOffset: 0, endOffset: 3, color: 'red', text: 'Art', note: 'secret too' }
    const highlight = await app.highlights.create.mutate(mark)
    await share(app, other, listId, 'editor')

    const seen = await other.bookmarks.getBookmark.query({ bookmarkId, includeContent: true })
    expect(seen).toMatchObject({ title: 'o', note: null, archived: false, favourited: false, tags: [{ name: 'news' }], content: { htmlContent: '<p>Article</p>' } })
    expect((await other.bookmarks.getBookmarks.query({ listId })).bookmarks).toMatchObject([{ id: bookmarkId, note: null, archived: false, favourited: false }])
    expect(await app.bookmarks.getBookmark.query({ bookmarkId })).toMatchObject({ note: 'secret', archived: true, favourited: true })
    // The filters go by what is shown, or they would tell.
    const filters = [{ archived: true }, { archived: false }, { favourited: true }, { favourited: false }]
    expect(await Promise.all(filters.map(filter => titles(other, { listId, ...filter })))).toEqual(['', 'o', '', 'o'])
    expect(await Promise.all(filters.map(filter => titles(app, { listId, ...filter })))).toEqual(['o', '', 'o', ''])

    expect((await other.highlights.getForBookmark.query({ bookmarkId })).highlights).toEqual([{ ...highlight, note: null }])
    expect((await app.highlights.getForBookmark.query({ bookmarkId })).highlights).toEqual([highlight])
    expect((await other.highlights.getAll.query({})).highlights).toEqual([])
    // Everybody has a place of their own.
    await app.bookmarks.updateReadingProgress.mutate({ bookmarkId, readingProgressOffset: 5 })
    await other.bookmarks.updateReadingProgress.mutate({ bookmarkId, readingProgressOffset: 9 })
    expect((await app.bookmarks.getReadingProgress.query({ bookmarkId })).readingProgressOffset).toBe(5)

    const change = (from: App) => [
      () => from.bookmarks.updateBookmark.mutate({ bookmarkId, title: 'x' }), () => from.bookmarks.deleteBookmark.mutate({ bookmarkId }), () => from.bookmarks.recrawlBookmark.mutate({ bookmarkId }),
      () => from.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagName: 'x' }], detach: [] }), () => from.highlights.create.mutate(mark), () => from.lists.getListsOfBookmark.query({ bookmarkId }),
    ]
    expect(await codes(change(other))).toEqual(Array(6).fill('FORBIDDEN'))
    expect(await codes(change(bob))).toEqual(Array(6).fill('NOT_FOUND'))
    expect(await codes([() => other.highlights.update.mutate({ highlightId: highlight.id, note: 'x' }), () => other.highlights.delete.mutate({ highlightId: highlight.id })])).toEqual(['NOT_FOUND', 'NOT_FOUND'])
    expect((await app.bookmarks.getBookmark.query({ bookmarkId })).title).toBe('o')
  })

  it('do not meet them outside the list', async () => {
    const { app, other } = await twoUsers()
    const listId = await makeList(app)
    const bookmarkId = await save(app, 'needle', { favourited: true })
    await app.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagName: 'news' }], detach: [] })
    await app.lists.addToList.mutate({ listId, bookmarkId })
    await share(app, other, listId, 'editor')
    const smart = await makeList(other, 'Smart', { type: 'smart', query: 'is:fav or list:Shared or is:text' })
    expect([await titles(other, {}), await titles(other, { listId: smart }), await titles(other, { listId })]).toEqual(['', '', 'needle'])
    for (const text of ['needle', 'list:Shared', '#news', '']) expect((await other.bookmarks.searchBookmarks.query({ text })).bookmarks, text).toEqual([])
    expect((await other.tags.list.query({})).tags).toEqual([])
    expect(await other.users.stats.query()).toMatchObject({ numBookmarks: 0, numLists: 1, numFavorites: 0 })
  })

  it('open the files of the list, as long as they are members', async () => {
    const { app, other, key, otherKey, otherId, adminCookie, bobKey, bobCookie } = await threeUsers()
    const listId = await makeList(app)
    const files: string[] = []
    for (const [bytes, assetType] of [[PNG, 'image'], [PDF, 'pdf']] as const) {
      const { assetId } = await uploadFile(key, bytes)
      const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'asset', assetType, assetId })
      await app.lists.addToList.mutate({ listId, bookmarkId })
      files.push(assetId)
    }
    const loose = (await uploadFile(key, PNG)).assetId
    const web = (cookie: string, id: string) => exports.default.fetch(new Request(`${ORIGIN}/api/keepit/assets/${id}`, { headers: { Cookie: cookie } }))
    const statuses = async () => {
      const found = []
      for (const id of [...files, loose]) {
        for (const response of [await getFile(otherKey, id), await getFile(bobKey, id), await web(bobCookie, id), await web(adminCookie, id)]) {
          found.push(response.status)
          await response.body?.cancel()
        }
      }
      return found.join(' ')
    }
    expect(await statuses()).toBe(Array(3).fill('404 404 404 200').join(' '))
    await share(app, other, listId, 'viewer')
    expect(await statuses()).toBe('200 404 404 200 200 404 404 200 404 404 404 200')
    expect(new Uint8Array(await (await getFile(otherKey, files[0]!)).arrayBuffer())).toEqual(PNG)
    await app.lists.removeCollaborator.mutate({ listId, userId: String(otherId) })
    expect(await statuses()).toBe(Array(3).fill('404 404 404 200').join(' '))
  })
})

describe('the end of sharing', () => {
  /** A list of the owner that both filled, and what the owner's app and the member's app still see of the other's bookmark. */
  async function filled() {
    const users = await threeUsers()
    const { app, other } = users
    const listId = await makeList(app)
    await share(app, other, listId, 'editor')
    const [owners, members] = [await save(app, 'o'), await save(other, 'm')]
    await app.lists.addToList.mutate({ listId, bookmarkId: owners })
    await other.lists.addToList.mutate({ listId, bookmarkId: members })
    await app.bookmarks.getBookmark.query({ bookmarkId: members })
    await other.bookmarks.getBookmark.query({ bookmarkId: owners })
    const gone = async () => codes([() => app.bookmarks.getBookmark.query({ bookmarkId: members }), () => other.bookmarks.getBookmark.query({ bookmarkId: owners })])
    return { ...users, listId, owners, members, gone }
  }
  const BOTH = ['NOT_FOUND', 'NOT_FOUND']

  it('comes when a member leaves or is taken out, with their bookmarks', async () => {
    const { app, other, otherId, listId, gone, members } = await filled()
    // A bookmark of theirs in a list of their own stays there.
    const own = await makeList(other, 'Own')
    await other.lists.addToList.mutate({ listId: own, bookmarkId: members })
    await other.lists.leaveList.mutate({ listId })
    expect(await gone()).toEqual(BOTH)
    expect([await titles(app, { listId }), await titles(other, { listId: own }), await titles(other, {})]).toEqual(['o', 'm', 'm'])
    expect(await failure(other.lists.get.query({ listId }))).toMatchObject({ code: 'NOT_FOUND' })
    expect((await app.lists.get.query({ listId })).hasCollaborators).toBe(false)

    await share(app, other, listId, 'editor')
    await other.lists.addToList.mutate({ listId, bookmarkId: members })
    await app.lists.removeCollaborator.mutate({ listId, userId: String(otherId) })
    expect(await gone()).toEqual(BOTH)
    expect(await titles(app, { listId })).toBe('o')
  })

  it('comes for one bookmark when it is taken out', async () => {
    const { app, other, listId, owners, members, gone } = await filled()
    await app.lists.removeFromList.mutate({ listId, bookmarkId: owners })
    await other.lists.removeFromList.mutate({ listId, bookmarkId: members })
    expect(await gone()).toEqual(BOTH)
  })

  it('comes with the list, and deletes no bookmark', async () => {
    const { app, other, listId, gone } = await filled()
    await app.lists.delete.mutate({ listId })
    expect(await gone()).toEqual(BOTH)
    expect([await titles(app, {}), await titles(other, {})]).toEqual(['o', 'm'])
    expect((await other.lists.list.query()).lists).toEqual([])
  })

  it('comes with an account, a member\'s or the owner\'s', async () => {
    const { app, other, bob, listId, otherPassword } = await filled()
    const bobs = await makeList(other, 'Alice\'s')
    await share(other, bob, bobs, 'viewer', 'bob@example.test')
    await other.users.deleteAccount.mutate({ password: otherPassword })
    expect(await titles(app, { listId })).toBe('o')
    expect((await app.lists.getCollaborators.query({ listId })).collaborators).toEqual([])
    expect((await bob.lists.list.query()).lists).toEqual([])
  })
})
