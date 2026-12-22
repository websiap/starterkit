import { TRPCError } from '@trpc/server'
import { database } from '@/server/db'
import { parseBookmarkId, parseBookmarkQuery, parseBookmarkRequest, parseBookmarkUpdate, parseNewBookmark, parseReadingProgress, parseSearch, parseTagChanges } from '../contract'
import { authed, ok, router } from '../trpc'

/** For procedures about a bookmark that do nothing yet: it must exist and be the caller's all the same. */
const ownBookmark = authed.input(parseBookmarkId).use(async ({ ctx, input, next }) => {
  ok(await database(ctx.env).keepitGetBookmark(ctx.user.id, input.bookmarkId))
  return next()
})
const unsupported = (): void => { throw new TRPCError({ code: 'BAD_REQUEST', message: 'This is not supported on this server.' }) }

export const bookmarks = router({
  createBookmark: authed.input(parseNewBookmark).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitCreateBookmark(ctx.user.id, input))),
  getBookmark: authed.input(parseBookmarkRequest).query(async ({ ctx, input }) => ok(await database(ctx.env).keepitGetBookmark(ctx.user.id, input.bookmarkId, input.includeContent))),
  getBookmarks: authed.input(parseBookmarkQuery).query(async ({ ctx, input }) => ok(await database(ctx.env).keepitGetBookmarks(ctx.user.id, input))),
  updateBookmark: authed.input(parseBookmarkUpdate).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitUpdateBookmark(ctx.user.id, input))),
  deleteBookmark: authed.input(parseBookmarkId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitDeleteBookmark(ctx.user.id, input.bookmarkId)) }),
  updateTags: authed.input(parseTagChanges).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitUpdateBookmarkTags(ctx.user.id, input))),

  searchBookmarks: authed.input(parseSearch).query(({ ctx, input }) => database(ctx.env).keepitSearchBookmarks(ctx.user.id, input)),
  // The app may also ask for an archive or a PDF of the page; this server makes neither.
  recrawlBookmark: authed.input(parseBookmarkId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitRecrawlBookmark(ctx.user.id, input.bookmarkId)) }),

  summarizeBookmark: authed.input(parseBookmarkId).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitSummarize(ctx.user.id, input.bookmarkId))),

  getReadingProgress: authed.input(parseBookmarkId).query(async ({ ctx, input }) => ok(await database(ctx.env).keepitReadingProgress(ctx.user.id, input.bookmarkId))),
  updateReadingProgress: authed.input(parseReadingProgress).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitSaveReadingProgress(ctx.user.id, input)) }),

  // Never (SPEC "Decisions").
  preserveOfflineCopy: ownBookmark.mutation(unsupported),
  preserveVideo: ownBookmark.mutation(unsupported),
})
