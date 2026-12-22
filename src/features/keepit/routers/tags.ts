import { database } from '@/server/db'
import { parseNewTag, parseTagId, parseTagQuery, parseTagUpdate } from '../contract'
import { authed, ok, router } from '../trpc'

export const tags = router({
  list: authed.input(parseTagQuery).query(({ ctx, input }) => database(ctx.env).keepitListTags(ctx.user.id, input)),
  get: authed.input(parseTagId).query(async ({ ctx, input }) => ok(await database(ctx.env).keepitGetTag(ctx.user.id, input.tagId))),
  create: authed.input(parseNewTag).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitCreateTag(ctx.user.id, input.name))),
  update: authed.input(parseTagUpdate).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitUpdateTag(ctx.user.id, input.tagId, input.name))),
  delete: authed.input(parseTagId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitDeleteTag(ctx.user.id, input.tagId)) }),
})
