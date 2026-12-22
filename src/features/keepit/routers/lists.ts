import { database } from '@/server/db'
import { parseBookmarkId, parseInvitationId, parseListDelete, parseListId, parseListItem, parseListUpdate, parseMember, parseMemberRole, parseNewCollaborator, parseNewList } from '../contract'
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

  // Sharing
  getCollaborators: authed.input(parseListId).query(async ({ ctx, input }) => ok(await database(ctx.env).keepitCollaborators(ctx.user.id, input.listId))),
  addCollaborator: authed.input(parseNewCollaborator).mutation(async ({ ctx, input }) => ok(await database(ctx.env).keepitInvite(ctx.user.id, input))),
  updateCollaboratorRole: authed.input(parseMemberRole).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitChangeMember(ctx.user.id, input)) }),
  removeCollaborator: authed.input(parseMember).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitChangeMember(ctx.user.id, input)) }),
  revokeInvitation: authed.input(parseInvitationId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitRevokeInvitation(ctx.user.id, input.invitationId)) }),
  getPendingInvitations: authed.query(({ ctx }) => database(ctx.env).keepitPendingInvitations(ctx.user.id)),
  acceptInvitation: authed.input(parseInvitationId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitAnswerInvitation(ctx.user.id, input.invitationId, true)) }),
  declineInvitation: authed.input(parseInvitationId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitAnswerInvitation(ctx.user.id, input.invitationId, false)) }),
  leaveList: authed.input(parseListId).mutation(async ({ ctx, input }) => { ok(await database(ctx.env).keepitLeaveList(ctx.user.id, input.listId)) }),
})
