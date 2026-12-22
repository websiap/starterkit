import { database } from '@/server/db'
import { parseBookmarkId, parseHighlightId, parseHighlightQuery, parseHighlightUpdate, parseNewHighlight } from '../contract'
import { authed, ok, router } from '../trpc'

export const highlights = router({
  getForBookmark: authed.input(parseBookmarkId).query(async ({ ctx, input }) => ({ highlights: ok(await database(ctx.env).keepitHighlightsOf(ctx.user.id, input.bookmarkId)) })),
  getAll: authed.input(parseHighlightQuery).query(({ ctx, input }) => database(ctx.env).keepitAllHighlights(ctx.user.id, input)),
  create: authed.input(parseNewHighlight).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitCreateHighlight(ctx.user.id, input))),
  update: authed.input(parseHighlightUpdate).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitUpdateHighlight(ctx.user.id, input))),
  delete: authed.input(parseHighlightId).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitDeleteHighlight(ctx.user.id, input.highlightId))),
})
