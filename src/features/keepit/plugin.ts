import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as ai from './ai'
import * as assets from './assets'
import * as bookmarks from './bookmarks'
import type { BookmarkQuery, BookmarkUpdate, HighlightQuery, HighlightUpdate, ImportedBookmark, ImportedList, ImportProblem, ListUpdate, MemberChange, NewBookmark, NewCollaborator, NewHighlight, NewList, NewPrompt, PromptUpdate, ReadingProgressUpdate, SearchQuery, StoredFile, TagChanges, TagQuery, UserSettings } from './contract'
import * as highlights from './highlights'
import { importBookmarks, importLists } from './import'
import { runAlarm, scheduleAlarm } from './jobs'
import * as keys from './keys'
import * as lists from './lists'
import * as prompts from './prompts'
import * as reading from './reading'
import { MIGRATIONS } from './schema'
import { searchBookmarks } from './search'
import * as sharing from './sharing'
import * as tags from './tags'
import * as users from './users'
import { queueEmbed, rebuildVectors } from './vectors'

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
    keepitDeleteAccount: write(({ storage, env }: RpcContext, userId: number, password: string, clientKey: string) => users.deleteAccount(storage, env.AUTH_PEPPER, userId, password, clientKey)),

    keepitCreateBookmark: write(({ sql }: RpcContext, userId: number, input: NewBookmark) => bookmarks.createBookmark(sql, userId, input)),
    keepitGetBookmark: read(({ sql }: RpcContext, userId: number, id: string, includeContent?: boolean) => bookmarks.getBookmark(sql, userId, id, includeContent)),
    keepitGetBookmarks: read(({ sql }: RpcContext, userId: number, query: BookmarkQuery) => bookmarks.getBookmarks(sql, userId, query)),
    keepitUpdateBookmark: write(({ sql }: RpcContext, userId: number, input: BookmarkUpdate) => bookmarks.updateBookmark(sql, userId, input)),
    keepitDeleteBookmark: write(({ sql }: RpcContext, userId: number, id: string) => bookmarks.deleteBookmark(sql, userId, id)),
    keepitUpdateBookmarkTags: write(({ sql }: RpcContext, userId: number, input: TagChanges) => tags.updateBookmarkTags(sql, userId, input)),

    keepitRecrawlBookmark: write(({ sql }: RpcContext, userId: number, id: string) => bookmarks.recrawlBookmark(sql, userId, id)),
    keepitSearchBookmarks: read(({ sql }: RpcContext, userId: number, query: SearchQuery, similar?: string[]) => searchBookmarks(sql, userId, query, similar)),

    keepitSummarize: steps((ctx: RpcContext, userId: number, id: string) => ai.summarize(ctx, userId, id)),
    keepitAiStatus: read(({ sql }: RpcContext) => ai.aiStatus(sql)),
    keepitRunBacklog: write(({ sql }: RpcContext, run: boolean) => ai.runBacklog(sql, run)),
    keepitRebuildVectors: write(({ sql }: RpcContext) => { rebuildVectors(sql); return ai.aiStatus(sql) }),
    keepitPrompts: read(({ sql }: RpcContext, userId: number) => prompts.listPrompts(sql, userId)),
    keepitCreatePrompt: write(({ sql }: RpcContext, userId: number, input: NewPrompt) => prompts.createPrompt(sql, userId, input)),
    keepitUpdatePrompt: write(({ sql }: RpcContext, userId: number, input: PromptUpdate) => prompts.updatePrompt(sql, userId, input)),
    keepitDeletePrompt: write(({ sql }: RpcContext, userId: number, id: string) => prompts.deletePrompt(sql, userId, id)),

    keepitCreateAsset: write(({ sql }: RpcContext, userId: number, file: StoredFile & { id: string }) => assets.createAsset(sql, userId, file)),
    keepitGetAsset: read(({ sql }: RpcContext, userId: number, id: string) => assets.getAsset(sql, userId, id)),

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
    keepitCollaborators: read(({ sql }: RpcContext, userId: number, listId: string) => sharing.collaboratorsOf(sql, userId, listId)),
    keepitInvite: write(({ storage }: RpcContext, userId: number, input: NewCollaborator) => sharing.invite(storage, userId, input)),
    keepitChangeMember: write(({ sql }: RpcContext, userId: number, input: MemberChange) => sharing.changeMember(sql, userId, input)),
    keepitRevokeInvitation: write(({ sql }: RpcContext, userId: number, id: string) => sharing.revokeInvitation(sql, userId, id)),
    keepitPendingInvitations: read(({ sql }: RpcContext, userId: number) => sharing.pendingInvitations(sql, userId)),
    keepitAnswerInvitation: write(({ sql }: RpcContext, userId: number, id: string, accept: boolean) => sharing.answerInvitation(sql, userId, id, accept)),
    keepitLeaveList: write(({ sql }: RpcContext, userId: number, listId: string) => sharing.leaveList(sql, userId, listId)),

    // Whole or not at all: a file is imported again when something went wrong halfway.
    keepitImportLists: write(({ sql, storage }: RpcContext, userId: number, items: ImportedList[]) => storage.transactionSync(() => importLists(sql, userId, items))),
    keepitImportBookmarks: write(({ sql, storage }: RpcContext, userId: number, items: (ImportedBookmark | ImportProblem)[]) => storage.transactionSync(() => importBookmarks(sql, userId, items))),

    keepitReadingProgress: read(({ sql }: RpcContext, userId: number, bookmarkId: string) => reading.getProgress(sql, userId, bookmarkId)),
    keepitSaveReadingProgress: write(({ sql }: RpcContext, userId: number, input: ReadingProgressUpdate) => reading.saveProgress(sql, userId, input)),
    keepitHighlightsOf: read(({ sql }: RpcContext, userId: number, bookmarkId: string) => highlights.highlightsOf(sql, userId, bookmarkId)),
    keepitAllHighlights: read(({ sql }: RpcContext, userId: number, query: HighlightQuery) => highlights.allHighlights(sql, userId, query)),
    keepitCreateHighlight: write(({ sql }: RpcContext, userId: number, input: NewHighlight) => highlights.createHighlight(sql, userId, input)),
    keepitUpdateHighlight: write(({ sql }: RpcContext, userId: number, input: HighlightUpdate) => highlights.updateHighlight(sql, userId, input)),
    keepitDeleteHighlight: write(({ sql }: RpcContext, userId: number, id: string) => highlights.deleteHighlight(sql, userId, id)),
  },
  // The alarm is not part of the database: a restored one, or one a migration gave jobs, has none yet.
  init: ({ storage }) => scheduleAlarm(storage),
  afterWrite: ({ sql, storage }) => {
    users.forgetStats(sql)
    lists.forgetSizes(sql)
    queueEmbed(sql)
    scheduleAlarm(storage)
  },
  alarm: runAlarm,
  userDeleted: (env, userId) => assets.deleteUserFiles(env.FILES, userId),
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
