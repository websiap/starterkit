import { database } from '@/server/db'
import { parseBookmarkId, parseListDelete, parseListId, parseListItem, parseListUpdate, parseNewList } from '../contract'
import { authed, ok, router } from '../trpc'

export const lists = router({
  list: authed.query(async ({ ctx }) => ({ lists: await database(ctx.env).keepitLists(ctx.user.id) })),
  get: authed.input(parseListId).query(async ({ ctx, input }) => ok(await database(ctx.env).keepitGetList(ctx.user.id, input.listId))),
  create: authed.input(parseNewList).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitCreateList(ctx.user.id, input))),
  edit: authed.input(parseListUpdate).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitEditList(ctx.user.id, input))),
  delete: authed.input(parseListDelete).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitDeleteList(ctx.user.id, input.listId, input.deleteChildren)) }),
  addToList: authed.input(parseListItem).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitAddToList(ctx.user.id, input.listId, input.bookmarkId)) }),
  removeFromList: authed.input(parseListItem).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitRemoveFromList(ctx.user.id, input.listId, input.bookmarkId)) }),
  getListsOfBookmark: authed.input(parseBookmarkId).query(async ({ ctx, input }) => ({ lists: ok(await database(ctx.env).keepitListsOfBookmark(ctx.user.id, input.bookmarkId)) })),
  stats: authed.query(async ({ ctx }) => ({ stats: await database(ctx.env).keepitListSizes(ctx.user.id) })),

  // Phase 3: nobody shares a list yet, so its only member is its owner.
  getPendingInvitations: authed.query((): never[] => []),
  getCollaborators: authed.input(parseListId).query(async ({ ctx: { env, user }, input }) => {
    ok(await database(env).keepitGetList(user.id, input.listId))
    return { collaborators: [] as never[], owner: { id: String(user.id), name: user.display_name ?? user.username, email: user.username, image: user.avatar_url ?? null } }
  }),
})
