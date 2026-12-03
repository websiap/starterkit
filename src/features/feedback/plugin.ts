import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { BoardInput, CommentInput, OwnPostPatch, PostInput, PostQuery, PostStatus, ProductCreateInput, ProductPatch, StaffPostPatch } from './contract'
import * as posts from './posts'
import * as products from './products'
import { rateAllowed, type RateCheck } from './rate'
import { migrations } from './schema'

// Customer support and product feedback for several products of one team (docs/feedback/SPEC.md). Tables are `fb_*`,
// migrations `feedback_*`, RPC methods start with `feedback`.
const plugin = definePlugin({
  name: 'feedback',
  after: ['auth'],
  migrations,
  rowlessTables: ['fb_rate'],
  rpc: {
    feedbackProducts: read(({ sql }: RpcContext) => products.listProducts(sql)),
    feedbackProductSummaries: read(({ sql }: RpcContext) => products.listProductSummaries(sql)),
    feedbackProduct: read(({ sql }: RpcContext, id: number) => products.getProduct(sql, id)),
    feedbackPublicProduct: read(({ sql }: RpcContext, slug: string) => products.publicProduct(sql, slug)),
    feedbackCreateProduct: write(({ storage }: RpcContext, input: ProductCreateInput) => products.createProduct(storage, input)),
    feedbackUpdateProduct: write(({ sql }: RpcContext, id: number, patch: ProductPatch) => products.updateProduct(sql, id, patch)),
    feedbackSetSsoSecret: write(({ sql }: RpcContext, id: number, encrypted: string | null) => products.setSsoSecret(sql, id, encrypted)),
    feedbackSsoSecret: read(({ sql }: RpcContext, id: number) => products.ssoSecret(sql, id)),
    feedbackSetArchived: write(({ sql }: RpcContext, id: number, archived: boolean) => products.setArchived(sql, id, archived)),
    feedbackSaveLogo: write(({ sql }: RpcContext, productId: number, contentType: string, bytes: Uint8Array) => products.saveLogo(sql, productId, contentType, bytes)),
    feedbackRemoveLogo: write(({ sql }: RpcContext, productId: number) => products.removeLogo(sql, productId)),
    feedbackPublicLogo: read(({ sql }: RpcContext, slug: string) => products.publicLogo(sql, slug)),

    feedbackBoards: read(({ sql }: RpcContext, productId: number) => products.listBoards(sql, productId)),
    feedbackCreateBoard: write(({ sql }: RpcContext, productId: number, input: BoardInput) => products.createBoard(sql, productId, input)),
    feedbackUpdateBoard: write(({ sql }: RpcContext, productId: number, id: number, input: BoardInput) => products.updateBoard(sql, productId, id, input)),
    feedbackDeleteBoard: write(({ sql }: RpcContext, productId: number, id: number) => products.deleteBoard(sql, productId, id)),
    feedbackOrderBoards: write(({ storage }: RpcContext, productId: number, ids: number[]) => products.orderBoards(storage, productId, ids)),

    feedbackPosts: read(({ sql }: RpcContext, productId: number, query: PostQuery, viewer: posts.Viewer) => posts.listPosts(sql, productId, query, viewer)),
    feedbackSimilarPosts: read(({ sql }: RpcContext, productId: number, title: string, viewer: posts.Viewer['kind']) => posts.similarPosts(sql, productId, title, viewer)),
    feedbackPost: read(({ sql }: RpcContext, productId: number, ref: { id: number } | { slug: string }, viewer: posts.Viewer) => posts.getPost(sql, productId, ref, viewer)),
    feedbackPublicBoards: read(({ sql }: RpcContext, productId: number) => posts.publicBoards(sql, productId)),
    feedbackVotedIds: read(({ sql }: RpcContext, productId: number, tokenHash: string, ids: number[]) => posts.votedIds(sql, productId, tokenHash, ids)),
    feedbackSitemap: read(({ sql }: RpcContext) => posts.sitemap(sql)),
    feedbackRoadmap: read(({ sql }: RpcContext, productId: number, tokenHash: string | null) => posts.roadmap(sql, productId, tokenHash)),
    feedbackCreatePost: write(({ storage }: RpcContext, productId: number, actor: posts.Actor, input: PostInput) => posts.createPost(storage, productId, actor, input)),
    feedbackUpdateOwnPost: write(({ storage }: RpcContext, productId: number, tokenHash: string, id: number, patch: OwnPostPatch) => posts.updateOwnPost(storage, productId, tokenHash, id, patch)),
    feedbackDeleteOwnPost: write(({ storage }: RpcContext, productId: number, tokenHash: string, id: number) => posts.deleteOwnPost(storage, productId, tokenHash, id)),
    feedbackStaffUpdatePost: write(({ storage }: RpcContext, productId: number, id: number, patch: StaffPostPatch) => posts.staffUpdatePost(storage, productId, id, patch)),
    feedbackBulkUpdatePosts: write(({ storage }: RpcContext, productId: number, ids: number[], change: { status?: PostStatus; boardId?: number }) => posts.bulkUpdatePosts(storage, productId, ids, change)),
    feedbackStaffDeletePost: write(({ storage }: RpcContext, productId: number, id: number) => posts.staffDeletePost(storage, productId, id)),
    feedbackToggleVote: write(({ storage }: RpcContext, productId: number, tokenHash: string, id: number) => posts.toggleVote(storage, productId, tokenHash, id)),
    feedbackAddComment: write(({ storage }: RpcContext, productId: number, actor: posts.Actor, postId: number, input: CommentInput) => posts.addComment(storage, productId, actor, postId, input)),
    feedbackUpdateComment: write(({ storage }: RpcContext, productId: number, actor: posts.Actor, id: number, body: string) => posts.updateComment(storage, productId, actor, id, body)),
    feedbackDeleteComment: write(({ storage }: RpcContext, productId: number, actor: posts.Actor, id: number) => posts.deleteComment(storage, productId, actor, id)),
    feedbackMergePost: write(({ storage }: RpcContext, productId: number, duplicateId: number, targetId: number) => posts.mergePost(storage, productId, duplicateId, targetId)),
    feedbackUnmergePost: write(({ storage }: RpcContext, productId: number, id: number) => posts.unmergePost(storage, productId, id)),

    /** Counts a call against its limits (`fb_rate` is short-lived, left out of backups, but still a write). */
    feedbackRateAllowed: write(({ sql }: RpcContext, checks: RateCheck[], windowMs: number) => rateAllowed(sql, checks, windowMs)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
