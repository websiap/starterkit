import { TRPCError } from '@trpc/server'
import { database } from '@/server/db'
import { parseBookmarkId, parseBookmarkQuery, parseBookmarkRequest, parseBookmarkUpdate, parseNewBookmark, parseReadingProgress, parseSearch, parseTagChanges } from '../contract'
import { authed, ok, router } from '../trpc'
import { similarTo } from '../vectors'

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

  searchBookmarks: authed.input(parseSearch).query(async ({ ctx, input }) => {
    const db = database(ctx.env)
    const { mode, text, sortOrder } = input
    const words = text.trim()
    // Only filters: there is no meaning to look for.
    if (mode === 'fts' || (mode === 'hybrid' && !words)) return db.keepitSearchBookmarks(ctx.user.id, input)
    if (!(await db.publicSettings())['keepit.ai']) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Semantic search is not enabled on this server.' })
    if (!words) throw new TRPCError({ code: 'BAD_REQUEST', message: 'Semantic search needs words to search for.' })
    if (sortOrder !== 'relevance') throw new TRPCError({ code: 'BAD_REQUEST', message: 'Semantic search sorts by relevance only.' })
    const similar = await similarTo(ctx.env, ctx.user.id, words)
    if (!similar && mode === 'semantic') throw new TRPCError({ code: 'BAD_GATEWAY', message: 'Semantic search does not answer now. Try again later.' })
    return db.keepitSearchBookmarks(ctx.user.id, input, similar ?? undefined)
  }),
  // The app may also ask for an archive or a PDF of the page; this server makes neither.
  recrawlBookmark: authed.input(parseBookmarkId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitRecrawlBookmark(ctx.user.id, input.bookmarkId)) }),

  summarizeBookmark: authed.input(parseBookmarkId).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitSummarize(ctx.user.id, input.bookmarkId))),

  getReadingProgress: authed.input(parseBookmarkId).query(async ({ ctx, input }) => ok(await database(ctx.env).keepitReadingProgress(ctx.user.id, input.bookmarkId))),
  updateReadingProgress: authed.input(parseReadingProgress).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitSaveReadingProgress(ctx.user.id, input)) }),

  // Never (SPEC "Decisions").
  preserveOfflineCopy: ownBookmark.mutation(unsupported),
  preserveVideo: ownBookmark.mutation(unsupported),
})
