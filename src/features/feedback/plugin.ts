import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { sessionHash } from '@/features/auth/server'
import { getSecret } from '@/features/settings/server'
import { getSetting } from '@/features/settings/read'
import type { AiPriceInput, AiUsagePeriod, ArticleInput, BoardInput, ChangelogInput, CollectionInput, CommentInput, HelpScope, InboxFilter, MessageInput, OwnPostPatch, PostInput,
  PostQuery, PostStatus, ProductCreateInput, ProductPatch, StaffMessageInput, StaffPostPatch, StartInput, RuleInput} from './contract'
import * as changelog from './changelog'
import * as help from './help'
import * as identity from './identity'
import * as inbox from './inbox'
import * as jobs from './jobs'
import * as live from './live'
import * as posts from './posts'
import * as products from './products'
import * as semantic from './semantic'
import { rateAllowed, type RateCheck } from './rate'
import { migrations } from './schema'
import * as turns from './turns'
import * as web from './web'
import { findVisitor } from './visitors'
import { invalidateFeedbackCache, invalidatesPublicFeedback } from './cache'

// Customer support and product feedback for several products of one team (docs/feedback/SPEC.md). Tables are `fb_*`,
// migrations `feedback_*`, RPC methods start with `feedback`.
const plugin = definePlugin({
  name: 'feedback',
  after: ['auth'],
  migrations,
  // fb_chunk_vectors and fb_vector_deletes describe the Vectorize index, which no backup holds (semantic.ts).
  rowlessTables: ['fb_rate', 'fb_chunk_vectors', 'fb_vector_deletes'],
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

    feedbackHelpCenter: read(({ sql }: RpcContext, productId: number) => help.helpCenter(sql, productId)),
    feedbackPublicHelp: read(({ sql }: RpcContext, productId: number) => help.publicHelp(sql, productId)),
    feedbackArticle: read(({ sql }: RpcContext, productId: number, ref: { id: number } | { slug: string }, scope: HelpScope, tokenHash: string | null) => help.getArticle(sql, productId, ref, scope, tokenHash)),
    feedbackSearchHelp: read(({ sql }: RpcContext, productId: number, query: string, scope: HelpScope, limit?: number) => help.searchHelp(sql, productId, query, scope, limit)),
    feedbackCreateCollection: write(({ sql }: RpcContext, productId: number, input: CollectionInput) => help.createCollection(sql, productId, input)),
    feedbackUpdateCollection: write(({ sql }: RpcContext, productId: number, id: number, input: CollectionInput) => help.updateCollection(sql, productId, id, input)),
    feedbackDeleteCollection: write(({ sql }: RpcContext, productId: number, id: number) => help.deleteCollection(sql, productId, id)),
    feedbackOrderCollections: write(({ storage }: RpcContext, productId: number, ids: number[]) => help.orderCollections(storage, productId, ids)),
    feedbackCreateArticle: write(({ storage }: RpcContext, productId: number, input: ArticleInput) => help.createArticle(storage, productId, input)),
    feedbackUpdateArticle: write(({ storage }: RpcContext, productId: number, id: number, input: ArticleInput) => help.updateArticle(storage, productId, id, input)),
    feedbackDeleteArticle: write(({ storage }: RpcContext, productId: number, id: number) => help.deleteArticle(storage, productId, id)),
    feedbackOrderArticles: write(({ storage }: RpcContext, productId: number, collectionId: number, ids: number[]) => help.orderArticles(storage, productId, collectionId, ids)),
    feedbackAnswerHelpful: write(({ storage }: RpcContext, productId: number, tokenHash: string, articleId: number, helpful: boolean) => help.answerHelpful(storage, productId, tokenHash, articleId, helpful)),

    feedbackChangelog: read(({ sql }: RpcContext, productId: number, scope: changelog.ChangelogScope) => changelog.listChangelog(sql, productId, scope)),
    feedbackChangelogEntry: read(({ sql }: RpcContext, productId: number, ref: { id: number } | { slug: string }, scope: changelog.ChangelogScope) => changelog.getChangelog(sql, productId, ref, scope)),
    feedbackCreateChangelog: write(({ storage }: RpcContext, productId: number, userId: number | null, input: ChangelogInput) => changelog.createChangelog(storage, productId, userId, input)),
    feedbackUpdateChangelog: write(({ storage }: RpcContext, productId: number, id: number, input: ChangelogInput, admin: boolean) => changelog.updateChangelog(storage, productId, id, input, admin)),
    feedbackDeleteChangelog: write(({ storage }: RpcContext, productId: number, id: number, admin: boolean) => changelog.deleteChangelog(storage, productId, id, admin)),
    feedbackPublishChangelog: write(({ storage }: RpcContext, productId: number, id: number, markDone: boolean) => changelog.publishChangelog(storage, productId, id, markDone)),

    feedbackVisitorConversations: read(({ sql }: RpcContext, productId: number, tokenHash: string | null) => inbox.visitorConversations(sql, productId, tokenHash)),
    feedbackVisitorThread: read(({ sql }: RpcContext, productId: number, tokenHash: string | null, id: number, after: number) => inbox.visitorThread(sql, productId, tokenHash, id, after)),
    feedbackVisitorUnread: read(({ sql }: RpcContext, productId: number, tokenHash: string | null) => inbox.visitorUnread(sql, productId, tokenHash)),
    feedbackVisitorId: read(({ sql }: RpcContext, productId: number, tokenHash: string) => findVisitor(sql, productId, tokenHash)?.id ?? null),
    feedbackStartConversation: write(({ storage }: RpcContext, productId: number, tokenHash: string, input: StartInput, ai: boolean) => inbox.startConversation(storage, productId, tokenHash, input, ai)),
    feedbackAddVisitorMessage: write(({ storage }: RpcContext, productId: number, tokenHash: string, id: number, input: MessageInput, ai: boolean) => inbox.addVisitorMessage(storage, productId, tokenHash, id, input, ai)),
    feedbackMarkVisitorRead: write(({ sql }: RpcContext, productId: number, tokenHash: string, id: number, seq: number) => inbox.markVisitorRead(sql, productId, tokenHash, id, seq)),
    feedbackIdentify: write(({ storage }: RpcContext, productId: number, tokenHash: string, claims: identity.SsoClaims) => identity.identify(storage, productId, tokenHash, claims)),
    feedbackLogout: write(({ sql }: RpcContext, productId: number, tokenHash: string) => identity.logout(sql, productId, tokenHash)),

    feedbackInbox: read(({ sql }: RpcContext, productId: number | null, filter: InboxFilter, q: string, cursor: string | null) => inbox.inboxList(sql, productId, filter, q, cursor)),
    feedbackInboxCounts: read(({ sql }: RpcContext) => inbox.inboxCounts(sql)),
    feedbackConversation: read(({ sql }: RpcContext, id: number, after: number) => inbox.staffThread(sql, id, after)),
    feedbackStaffReply: write(({ storage }: RpcContext, userId: number, id: number, input: StaffMessageInput) => inbox.staffReply(storage, userId, id, input)),
    feedbackMarkStaffRead: write(({ sql }: RpcContext, id: number) => inbox.markStaffRead(sql, id)),
    feedbackSnoozeConversation: write(({ storage }: RpcContext, id: number, until: number) => inbox.snoozeConversation(storage, id, until)),
    feedbackCloseConversation: write(({ storage }: RpcContext, id: number) => inbox.closeConversation(storage, id)),
    feedbackDeleteVisitor: write(({ storage, state }: RpcContext, productId: number, visitorId: number) => {
      const result = identity.deleteVisitor(storage, productId, visitorId)
      for (const id of result?.visitorIds ?? []) live.closeVisitor(state, id)
      return result
    }),

    // The AI agent (turns.ts): `FeedbackAgent` reads its context and saves through these; writes ignore a run that
    // is no longer running.
    feedbackAiConfig: read(async ({ storage, sql, env }: RpcContext) => ({
      baseUrl: getSetting(sql, 'feedback.aiBaseUrl'),
      apiKey: await getSecret(storage, env, 'feedback.aiApiKey').catch(() => null) ?? '',
      model: getSetting(sql, 'feedback.aiModel'),
    })),
    feedbackAgentContext: read(({ sql }: RpcContext, runId: number) => turns.agentContext(sql, runId)),
    feedbackProductContext: read(({ sql }: RpcContext, productId: number) => turns.productContext(sql, productId)),
    feedbackAgentPostPreview: read(({ sql }: RpcContext, productId: number, postId: number, action: 'voted' | 'commented') => turns.postCard(sql, productId, postId, action)),
    feedbackRecordAiTest: write(({ sql }: RpcContext, productId: number, model: string, usage: { input: number; output: number }) => turns.recordAiTest(sql, productId, model, usage)),
    feedbackAgentCreatePost: write(({ storage }: RpcContext, runId: number, input: PostInput) => turns.agentCreatePost(storage, runId, input)),
    feedbackAgentVote: write(({ storage }: RpcContext, runId: number, postId: number) => turns.agentVote(storage, runId, postId)),
    feedbackAgentComment: write(({ storage }: RpcContext, runId: number, postId: number, body: string) => turns.agentComment(storage, runId, postId, body)),
    feedbackSaveAiReply: write(({ storage }: RpcContext, runId: number, reply: turns.AiReply) => turns.saveAiReply(storage, runId, reply)),
    feedbackFailRun: write(({ storage }: RpcContext, runId: number, error: string) => turns.failRun(storage, runId, error)),
    feedbackTakeover: write(({ storage }: RpcContext, userId: number, id: number) => turns.takeover(storage, userId, id)),
    feedbackRequestHandoff: write(({ storage }: RpcContext, productId: number, tokenHash: string, id: number) => turns.requestHandoff(storage, productId, tokenHash, id)),
    feedbackRules: read(({ sql }: RpcContext, productId: number) => turns.listRules(sql, productId)),
    feedbackCreateRule: write(({ sql }: RpcContext, productId: number, input: RuleInput) => turns.createRule(sql, productId, input)),
    feedbackUpdateRule: write(({ sql }: RpcContext, productId: number, id: number, input: RuleInput) => turns.updateRule(sql, productId, id, input)),
    feedbackDeleteRule: write(({ sql }: RpcContext, productId: number, id: number) => turns.deleteRule(sql, productId, id)),
    feedbackAiUsage: read(({ sql }: RpcContext, days: AiUsagePeriod, offsetMinutes: number) => turns.aiUsageReport(sql, days, offsetMinutes)),
    feedbackSetAiPrice: write(({ sql }: RpcContext, input: AiPriceInput) => turns.setAiPrice(sql, input)),
    feedbackDeleteAiPrice: write(({ sql }: RpcContext, model: string) => turns.deleteAiPrice(sql, model)),

    // Websites the AI reads (web.ts): admins manage them; the alarm crawls them; the agent searches and reads pages.
    feedbackWebSites: read(({ sql }: RpcContext, productId: number) => web.listSites(sql, productId)),
    feedbackAddWebSite: write(({ storage }: RpcContext, productId: number, site: { url: string; host: string }) => web.addSite(storage, productId, site)),
    feedbackCrawlWebSite: write(({ storage }: RpcContext, productId: number, id: number) => web.crawlSite(storage, productId, id)),
    feedbackDeleteWebSite: write(({ storage }: RpcContext, productId: number, id: number) => web.deleteSite(storage, productId, id)),
    feedbackWebPages: read(({ sql }: RpcContext, productId: number, siteId: number) => web.listPages(sql, productId, siteId)),
    feedbackSearchWeb: read(({ sql }: RpcContext, productId: number, query: string, limit?: number) => web.searchWeb(sql, productId, query, limit)),
    feedbackWebPage: read(({ sql }: RpcContext, productId: number, id: number) => web.webPage(sql, productId, id)),

    // Semantic search (semantic.ts): admins turn it on or off and rebuild the index; the agent resolves what it found.
    feedbackSemanticStatus: read(({ sql }: RpcContext) => semantic.semanticStatus(sql)),
    feedbackSemanticEnabled: read(({ sql }: RpcContext) => semantic.semanticEnabled(sql)),
    feedbackSetSemantic: write(({ storage }: RpcContext, enabled: boolean) => semantic.setSemantic(storage, enabled)),
    feedbackRebuildSemantic: write(({ storage }: RpcContext) => semantic.rebuildSemantic(storage)),
    feedbackChunkHits: read(({ sql }: RpcContext, productId: number, ids: number[]) => semantic.chunkHits(sql, productId, ids)),

    /** Counts a call against its limits (`fb_rate` is short-lived, left out of backups, but still a write). */
    feedbackRateAllowed: write(({ sql }: RpcContext, checks: RateCheck[], windowMs: number) => rateAllowed(sql, checks, windowMs)),
  },
  // Live updates (live.ts): pings are answered by the runtime; the socket handlers only read. The Worker's live routes
  // forward upgrades here: staff with their session token, a widget with the visitor its ticket names.
  init: ({ state }) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  fetch: async ({ state, sql }, request) => {
    const url = new URL(request.url)
    if (url.pathname === live.STAFF_PATH) return live.connectStaff(state, sql, await sessionHash(request.headers.get('X-Session-Token')))
    if (url.pathname === live.VISITOR_PATH) {
      return live.connectVisitor(state, sql, Number(request.headers.get('X-Feedback-Product')), Number(request.headers.get('X-Feedback-Visitor-Id')))
    }
    return null
  },
  webSocketMessage: ({ sql }, socket) => live.receive(sql, socket),
  webSocketClose: (_ctx, socket, code) => socket.close(code === 1005 || code === 1006 ? 1000 : code),
  webSocketError: (_ctx, socket) => socket.close(1011, 'Koneksi berakhir'),
  // After every write: the alarm points at the next job (snooze wake-ups, crawl steps), then the changes the write recorded go to the
  // open sockets; other plugins' writes (sign out, a deleted or deactivated account) re-check staff sessions.
  afterWrite: ({ sql, state, storage }, method) => {
    if (invalidatesPublicFeedback(method)) invalidateFeedbackCache(sql)
    jobs.scheduleAlarm(storage)
    live.flush(state, sql, !method.startsWith('feedback'))
  },
  alarm: ctx => jobs.runAlarm(ctx, { snooze_wake: inbox.wakeSnoozed, run_timeout: turns.timeoutRun, web_crawl: { steps: web.crawlStep }, vector_sync: { steps: semantic.syncStep } }),
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
