// UrunJawab: a public question-and-answer community (docs/urunjawab/SPEC.md).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { getSecret } from '@/features/settings/server'
import { getSetting } from '@/features/settings/read'
import { clearCache } from './cache'
import type { CloseReason, Counts, QuestionInput, Sort } from './contract'
import * as moderation from './moderation'
import * as notifications from './notifications'
import * as posts from './posts'
import * as profiles from './profiles'
import * as queries from './queries'
import * as reactions from './reactions'
import { migrations } from './schema'
import { viewerOf } from './viewer'

const plugin = definePlugin({
  name: 'urunjawab',
  after: ['auth'],
  migrations,
  rowlessTables: ['uj_rate'],
  afterWrite: ({ sql }, method) => clearCache(sql, method),
  rpc: {
    // Public pages. `userId` is null for a visitor.
    urunjawabQuestions: read(({ sql }: RpcContext, sort: Sort, cursor: string | null) => queries.listQuestions(sql, sort, null, cursor)),
    urunjawabTags: read(({ sql }: RpcContext) => queries.listTags(sql)),
    urunjawabTagQuestions: read(({ sql }: RpcContext, slug: string, sort: Sort, cursor: string | null) => {
      const tag = queries.findTag(sql, slug)
      return tag && { tag, list: queries.listQuestions(sql, sort, tag, cursor) }
    }),
    urunjawabQuestion: read(({ sql }: RpcContext, userId: number | null, id: number, page: number, answerId: number | null) => queries.questionPage(sql, userId, id, page, answerId)),
    urunjawabHistory: read(({ sql }: RpcContext, userId: number, id: number) => queries.history(sql, userId, id)),
    urunjawabProfile: read(({ sql }: RpcContext, userId: number | null, handle: string) => profiles.profile(sql, userId, handle)),
    urunjawabSearch: read(({ sql }: RpcContext, query: string, page: number) => queries.search(sql, query, page)),
    urunjawabSimilar: read(({ sql }: RpcContext, title: string) => queries.similar(sql, title)),
    urunjawabSitemap: read(({ sql }: RpcContext) => queries.sitemap(sql)),

    // Writing.
    urunjawabRights: read(({ sql }: RpcContext, userId: number) => viewerOf(sql, userId)?.rights ?? null),
    /** What a post of this account must pass first: null when no Turnstile check is due. */
    urunjawabTurnstile: read(async ({ sql, storage, env }: RpcContext, userId: number): Promise<{ siteKey: string; secret: string } | null> => {
      const siteKey = getSetting(sql, 'urunjawab.turnstileSiteKey')
      if (!siteKey || viewerOf(sql, userId)?.rights.approved) return null
      const secret = await getSecret(storage, env, 'urunjawab.turnstileSecret')
      return secret ? { siteKey, secret } : null
    }),
    urunjawabAsk: write(({ storage }: RpcContext, userId: number, input: QuestionInput) => posts.ask(storage, userId, input)),
    urunjawabAnswer: write(({ storage }: RpcContext, userId: number, questionId: number, input: { body: string }) => posts.answer(storage, userId, questionId, input)),
    urunjawabEditable: read(({ sql }: RpcContext, userId: number, id: number) => posts.editable(sql, userId, id)),
    urunjawabEdit: write(({ storage }: RpcContext, userId: number, id: number, input: Record<string, unknown>) => posts.edit(storage, userId, id, input)),
    urunjawabDelete: write(({ storage }: RpcContext, userId: number, id: number) => posts.remove(storage, userId, id)),
    urunjawabClose: write(({ storage }: RpcContext, userId: number, id: number, reason: CloseReason, duplicateOf: number | null) => posts.close(storage, userId, id, reason, duplicateOf)),
    urunjawabReopen: write(({ sql }: RpcContext, userId: number, id: number) => posts.reopen(sql, userId, id)),
    urunjawabVote: write(({ storage }: RpcContext, userId: number, id: number, value: -1 | 0 | 1) => reactions.vote(storage, userId, id, value)),
    urunjawabAccept: write(({ storage }: RpcContext, userId: number, id: number, accepted: boolean) => reactions.accept(storage, userId, id, accepted)),
    urunjawabComment: write(({ storage }: RpcContext, userId: number, postId: number, body: unknown) => reactions.comment(storage, userId, postId, body)),
    urunjawabDeleteComment: write(({ storage }: RpcContext, userId: number, id: number) => reactions.removeComment(storage, userId, id)),
    urunjawabReport: write(({ storage }: RpcContext, userId: number, input: moderation.ReportInput) => moderation.report(storage, userId, input)),

    // A member's own pages.
    urunjawabMine: read(({ sql }: RpcContext, userId: number) => profiles.myPosts(sql, userId)),
    urunjawabMyProfile: read(({ sql }: RpcContext, userId: number) => profiles.myProfile(sql, userId)),
    urunjawabSaveBio: write(({ sql }: RpcContext, userId: number, bio: unknown) => profiles.saveBio(sql, userId, bio)),
    urunjawabNotifications: read(({ sql }: RpcContext, userId: number) => notifications.listNotifications(sql, userId)),
    urunjawabReadNotifications: write(({ sql }: RpcContext, userId: number, lastId: number) => notifications.markRead(sql, userId, lastId)),
    urunjawabCounts: read(({ sql }: RpcContext, userId: number): Counts => ({ unread: notifications.unreadCount(sql, userId), moderation: moderation.moderationCounts(sql, userId) })),

    // Moderation.
    urunjawabQueue: read(({ sql }: RpcContext, userId: number) => moderation.queue(sql, userId)),
    urunjawabApprove: write(({ storage }: RpcContext, userId: number, id: number) => moderation.review(storage, userId, id, { approve: true })),
    urunjawabReject: write(({ storage }: RpcContext, userId: number, id: number, reason: unknown) => moderation.review(storage, userId, id, { approve: false, reason })),
    urunjawabDeleted: read(({ sql }: RpcContext, userId: number, page: number) => moderation.deletedItems(sql, userId, page)),
    urunjawabErasePost: write(({ storage }: RpcContext, userId: number, id: number) => moderation.erasePost(storage, userId, id)),
    urunjawabEraseComment: write(({ storage }: RpcContext, userId: number, id: number) => moderation.eraseComment(storage, userId, id)),
    urunjawabRestore: write(({ storage }: RpcContext, userId: number, id: number) => moderation.restore(storage, userId, id)),
    urunjawabRemoveVersion: write(({ sql }: RpcContext, userId: number, id: number) => moderation.removeVersion(sql, userId, id)),
    urunjawabReports: read(({ sql }: RpcContext, userId: number) => moderation.reports(sql, userId)),
    urunjawabSettle: write(({ storage }: RpcContext, userId: number, id: number, removeContent: boolean) => moderation.settle(storage, userId, id, removeContent)),
    urunjawabWithdraw: write(({ sql }: RpcContext, userId: number, target: number) => moderation.withdraw(sql, userId, target)),
    urunjawabSaveTag: write(({ sql }: RpcContext, userId: number, id: number, input: Record<string, unknown>) => moderation.saveTag(sql, userId, id, input)),
    urunjawabMergeTag: write(({ storage }: RpcContext, userId: number, id: number, into: number | null) => moderation.mergeTag(storage, userId, id, into)),
    urunjawabDeleteTag: write(({ sql }: RpcContext, userId: number, id: number) => moderation.removeTag(sql, userId, id)),

    // Called only by routes under /api/admin.
    urunjawabModerators: read(({ sql }: RpcContext) => moderation.moderators(sql)),
    urunjawabSetModerator: write(({ storage }: RpcContext, target: number, on: boolean) => moderation.setModerator(storage, target, on)),
    urunjawabAdminSummary: read(async ({ sql, storage, env }: RpcContext) =>
      moderation.adminSummary(sql, getSetting(sql, 'urunjawab.turnstileSiteKey') !== '' && await getSecret(storage, env, 'urunjawab.turnstileSecret') !== null)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
