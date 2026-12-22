import { describe, expect, it } from 'vitest'
import { call, loginName, PASSWORD } from '../../../tests/helpers'
import { DEFAULT_SETTINGS } from './contract'
import { failure, fileKeys, inDb, PNG, twoUsers, uploadFile } from './testing'

describe('users.settings', () => {
  it('starts with the defaults, and keeps what is sent', async () => {
    const { app, other } = await twoUsers()
    expect(await app.users.settings.query()).toEqual(DEFAULT_SETTINGS)
    const changes = { readerFontSize: 18, readerLineHeight: 1.5, readerFontFamily: 'serif', archiveDisplayBehaviour: 'hide', curatedTagIds: ['a'] } as const
    await app.users.updateSettings.mutate(changes)
    await app.users.updateSettings.mutate({ timezone: 'Asia/Jakarta', readerFontFamily: null })
    expect(await app.users.settings.query()).toEqual({ ...DEFAULT_SETTINGS, ...changes, timezone: 'Asia/Jakarta', readerFontFamily: null })
    expect(await other.users.settings.query()).toEqual(DEFAULT_SETTINGS)
    for (const wrong of [{ readerFontSize: 100 }, { timezone: 'Mars/Base' }, { tagStyle: 'loud' }, { backupsEnabled: null }]) {
      expect(await failure(app.users.updateSettings.mutate(wrong)), JSON.stringify(wrong)).toMatchObject({ code: 'BAD_REQUEST' })
    }
  })
})

describe('users.stats', () => {
  it('counts, follows new writes, and puts hours and days in the user\'s time zone', async () => {
    const { app, other } = await twoUsers()
    expect(await app.users.stats.query()).toMatchObject({ numBookmarks: 0, topDomains: [], bookmarksBySource: [] })
    // Thursday 1 January 2026, 20:00 UTC: already Friday 03:00 in Jakarta.
    const createdAt = new Date(Date.UTC(2026, 0, 1, 20))
    await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://www.example.com/a', source: 'mobile', favourited: true, createdAt })
    await app.bookmarks.createBookmark.mutate({ type: 'link', url: 'https://example.com/b', source: 'mobile', archived: true, createdAt })
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a', createdAt })
    await app.bookmarks.updateTags.mutate({ bookmarkId, attach: [{ tagName: 'x' }], detach: [] })
    await app.lists.create.mutate({ name: 'L', icon: '📌' })
    const stats = await app.users.stats.query()
    expect(stats).toMatchObject({
      numBookmarks: 3, numFavorites: 1, numArchived: 1, numTags: 1, numLists: 1, numHighlights: 0, bookmarksByType: { link: 2, text: 1, asset: 0 },
      topDomains: [{ domain: 'example.com', count: 2 }], tagUsage: [{ name: 'x', count: 1 }], bookmarksBySource: [{ source: 'mobile', count: 2 }, { source: null, count: 1 }],
    })
    expect(stats.bookmarkingActivity.byHour).toHaveLength(24)
    expect(stats.bookmarkingActivity.byHour[20]).toEqual({ hour: 20, count: 3 })
    expect(stats.bookmarkingActivity.byDayOfWeek[4]).toEqual({ day: 4, count: 3 })
    await app.users.updateSettings.mutate({ timezone: 'Asia/Jakarta' })
    const { bookmarkingActivity } = await app.users.stats.query()
    expect(bookmarkingActivity.byHour[3]!.count).toBe(3)
    expect(bookmarkingActivity.byDayOfWeek[5]!.count).toBe(3)
    expect((await other.users.stats.query()).numBookmarks).toBe(0)
  })
})

describe('users.deleteAccount', () => {
  it('needs the password, deletes everything, and refuses an admin', async () => {
    const { app, other, otherId, otherKey, otherPassword } = await twoUsers()
    const { assetId } = await uploadFile(otherKey, PNG)
    await other.bookmarks.createBookmark.mutate({ type: 'asset', assetType: 'image', assetId })
    // Another message than tRPC's own, which would sign the app out.
    expect(await failure(other.users.deleteAccount.mutate({ password: 'wrong' }))).toEqual({ code: 'UNAUTHORIZED', message: 'Wrong password.' })
    expect(await failure(other.users.deleteAccount.mutate({}))).toMatchObject({ code: 'UNAUTHORIZED' })
    expect(await failure(app.users.deleteAccount.mutate({ password: PASSWORD }))).toMatchObject({ code: 'FORBIDDEN' })
    expect(await fileKeys()).toHaveLength(1)
    await other.users.deleteAccount.mutate({ password: otherPassword })
    expect(await failure(other.users.whoami.query())).toEqual({ code: 'UNAUTHORIZED', message: 'UNAUTHORIZED' })
    expect(await inDb(sql => sql.exec('SELECT 1 FROM users WHERE id = ?', otherId).toArray())).toEqual([])
    expect(await fileKeys()).toEqual([])
  })

  it('counts its attempts with those of the web login', async () => {
    const { other } = await twoUsers()
    for (let i = 0; i < 5; i++) expect(await failure(other.users.deleteAccount.mutate({ password: 'wrong' }))).toMatchObject({ code: 'UNAUTHORIZED' })
    expect(await failure(other.users.deleteAccount.mutate({ password: 'wrong' }))).toMatchObject({ code: 'TOO_MANY_REQUESTS' })
    expect((await call('/api/auth/login', { method: 'POST', body: { username: loginName('alice'), password: PASSWORD } })).status).toBe(429)
  })
})

describe('procedures of later phases', () => {
  it('answer empty results of the right shape', async () => {
    const { app, userId } = await twoUsers()
    const { id: bookmarkId } = await app.bookmarks.createBookmark.mutate({ type: 'text', text: 'a' })
    const { id: listId } = await app.lists.create.mutate({ name: 'L', icon: '📌' })
    expect(await app.lists.getPendingInvitations.query()).toEqual([])
    const email = loginName('owner')
    expect(await app.lists.getCollaborators.query({ listId })).toEqual({ collaborators: [], owner: { id: String(userId), name: 'owner', email, image: null } })
    expect(await app.highlights.getForBookmark.query({ bookmarkId })).toEqual({ highlights: [] })
    expect(await app.highlights.getAll.query()).toEqual({ highlights: [], nextCursor: null })
    expect(await app.bookmarks.getReadingProgress.query({ bookmarkId })).toEqual({ readingProgressOffset: null, readingProgressAnchor: null, readingProgressPercent: null })
    expect(await app.prompts.list.query()).toEqual([])
    expect(await app.subscriptions.getSubscriptionStatus.query()).toMatchObject({ tier: 'free', hasActiveSubscription: false, provider: null })
    expect(await app.subscriptions.getQuotaUsage.query()).toEqual({ bookmarks: { used: 1, quota: null, unlimited: true }, storage: { used: 0, quota: null, unlimited: true } })
    expect(await failure(app.subscriptions.syncWithRevenueCat.mutate())).toMatchObject({ code: 'PRECONDITION_FAILED' })
    expect(await failure(app.bookmarks.preserveVideo.mutate({ bookmarkId }))).toMatchObject({ code: 'BAD_REQUEST' })
    expect(await failure(app.bookmarks.preserveOfflineCopy.mutate({ bookmarkId }))).toMatchObject({ code: 'BAD_REQUEST' })
  })
})
