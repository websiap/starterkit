import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as bookmarks from './bookmarks'
import type { BookmarkQuery, BookmarkUpdate, ListUpdate, NewBookmark, NewList, TagChanges, TagQuery, UserSettings } from './contract'
import * as keys from './keys'
import * as lists from './lists'
import { MIGRATIONS } from './schema'
import * as tags from './tags'
import * as users from './users'

// A bookmark keeper the Karakeep mobile app uses as its server (docs/keepit/SPEC.md).
const plugin = definePlugin({
  name: 'keepit',
  after: ['auth'],
  // The app calls /api/trpc and /api/assets; the starter serves them from routes/api/keepit-app/api/... Those routes
  // check the API key themselves. Our web UI's own routes go under /api/keepit, where the starter checks the session.
  serverApi: { prefix: '/api/keepit-app', rootPaths: ['api/trpc', 'api/assets'], error: c => c.json({ error: 'Internal server error' }, 500) },
  migrations: MIGRATIONS,
  rpc: {
    keepitCreateApiKey: write(({ sql, env }: RpcContext, userId: number, name: string) => keys.createApiKey(sql, env.AUTH_PEPPER, userId, name)),
    keepitExchangeKey: write(({ storage, env }: RpcContext, input: { name: string; email: string; password: string }, clientKey: string) => keys.exchangeKey(storage, env.AUTH_PEPPER, input, clientKey)),
    // A write: it counts wrong keys.
    keepitValidateKey: write(({ storage, env }: RpcContext, key: string, clientKey: string) => keys.validateKey(storage, env.AUTH_PEPPER, key, clientKey)),
    keepitKeyUser: read(({ sql, env }: RpcContext, key: string) => keys.keyUser(sql, env.AUTH_PEPPER, key)),
    keepitTouchKey: write(({ sql }: RpcContext, id: string) => keys.touchKey(sql, id)),
    keepitListKeys: read(({ sql }: RpcContext, userId: number) => keys.listKeys(sql, userId)),
    keepitRevokeKey: write(({ sql }: RpcContext, userId: number, id: string) => keys.revokeKey(sql, userId, id)),

    keepitSettings: read(({ sql }: RpcContext, userId: number) => users.getSettings(sql, userId)),
    keepitUpdateSettings: write(({ sql }: RpcContext, userId: number, changes: Partial<UserSettings>) => users.updateSettings(sql, userId, changes)),
    keepitStats: read(({ sql }: RpcContext, userId: number) => users.getStats(sql, userId)),

    keepitCreateBookmark: write(({ sql }: RpcContext, userId: number, input: NewBookmark) => bookmarks.createBookmark(sql, userId, input)),
    keepitGetBookmark: read(({ sql }: RpcContext, userId: number, id: string) => bookmarks.getBookmark(sql, userId, id)),
    keepitGetBookmarks: read(({ sql }: RpcContext, userId: number, query: BookmarkQuery) => bookmarks.getBookmarks(sql, userId, query)),
    keepitUpdateBookmark: write(({ sql }: RpcContext, userId: number, input: BookmarkUpdate) => bookmarks.updateBookmark(sql, userId, input)),
    keepitDeleteBookmark: write(({ sql }: RpcContext, userId: number, id: string) => bookmarks.deleteBookmark(sql, userId, id)),
    keepitUpdateBookmarkTags: write(({ sql }: RpcContext, userId: number, input: TagChanges) => tags.updateBookmarkTags(sql, userId, input)),

    keepitListTags: read(({ sql }: RpcContext, userId: number, query: TagQuery) => tags.listTags(sql, userId, query)),
    keepitGetTag: read(({ sql }: RpcContext, userId: number, id: string) => tags.getTag(sql, userId, id)),
    keepitCreateTag: write(({ sql }: RpcContext, userId: number, name: string) => tags.createTag(sql, userId, name)),
    keepitUpdateTag: write(({ sql }: RpcContext, userId: number, id: string, name?: string) => tags.updateTag(sql, userId, id, name)),
    keepitDeleteTag: write(({ sql }: RpcContext, userId: number, id: string) => tags.deleteTag(sql, userId, id)),

    keepitLists: read(({ sql }: RpcContext, userId: number) => lists.listLists(sql, userId)),
    keepitGetList: read(({ sql }: RpcContext, userId: number, id: string) => lists.getList(sql, userId, id)),
    keepitCreateList: write(({ sql }: RpcContext, userId: number, input: NewList) => lists.createList(sql, userId, input)),
    keepitEditList: write(({ sql }: RpcContext, userId: number, input: ListUpdate) => lists.editList(sql, userId, input)),
    keepitDeleteList: write(({ sql }: RpcContext, userId: number, id: string, deleteChildren: boolean) => lists.deleteList(sql, userId, id, deleteChildren)),
    keepitAddToList: write(({ sql }: RpcContext, userId: number, listId: string, bookmarkId: string) => lists.addToList(sql, userId, listId, bookmarkId)),
    keepitRemoveFromList: write(({ sql }: RpcContext, userId: number, listId: string, bookmarkId: string) => lists.removeFromList(sql, userId, listId, bookmarkId)),
    keepitListsOfBookmark: read(({ sql }: RpcContext, userId: number, bookmarkId: string) => lists.listsOfBookmark(sql, userId, bookmarkId)),
    keepitListSizes: read(({ sql }: RpcContext, userId: number) => lists.listSizes(sql, userId)),
  },
  afterWrite: ({ sql }) => users.forgetStats(sql),
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
