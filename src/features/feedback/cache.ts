// Per-DO-instance in-memory cache for Feedback's read-mostly public views (product summaries, public product
// lookup, public boards, help center, and published changelog). Keyed by SqlStorage so fresh test DBs never leak.
// Invalidated synchronously via plugin.afterWrite whenever products, boards, posts, help, or changelogs change.
import type { ArticleSummary, ChangelogEntry, Collection, Product, ProductSummary } from './contract'

const MAX_MAP_ENTRIES = 200

export type PublicBoard = { id: number; slug: string; name: string; description: string; accepts_posts: boolean; post_count: number }

export type FeedbackPublicCache = {
  summaries?: ProductSummary[]
  products: Map<string, Product | null>
  boards: Map<number, PublicBoard[]>
  help: Map<number, (Collection & { articles: ArticleSummary[] })[] | null>
  changelog: Map<string, ChangelogEntry[] | null>
}

const caches = new WeakMap<SqlStorage, FeedbackPublicCache>()

export function feedbackCacheOf(sql: SqlStorage): FeedbackPublicCache {
  let entry = caches.get(sql)
  if (!entry) {
    entry = { products: new Map(), boards: new Map(), help: new Map(), changelog: new Map() }
    caches.set(sql, entry)
  }
  return entry
}

export function setBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.size >= MAX_MAP_ENTRIES && !map.has(key)) map.clear()
  map.set(key, value)
}

export function invalidateFeedbackCache(sql: SqlStorage): void {
  caches.delete(sql)
}

// Writes that never affect public products, boards, help center, or changelog listings.
const NON_PUBLIC_WRITES = new Set([
  'login',
  'logout',
  'register',
  'changePassword',
  'authGoogleStart',
  'authGoogleConsume',
  'authGoogleLogin',
  'authUpdateProfile',
  'authRecoveryAdmins',
  'authRecover',
  'recoverAdmin',
  'createUser',
  'updateUser',
  'deleteUser',
  'feedbackRateAllowed',
  'feedbackStartConversation',
  'feedbackAddVisitorMessage',
  'feedbackMarkVisitorRead',
  'feedbackIdentify',
  'feedbackLogout',
  'feedbackStaffReply',
  'feedbackMarkStaffRead',
  'feedbackSnoozeConversation',
  'feedbackCloseConversation',
  'feedbackDeleteVisitor',
  'feedbackRecordAiTest',
  'feedbackSaveAiReply',
  'feedbackFailRun',
  'feedbackTakeover',
  'feedbackRequestHandoff',
  'feedbackCreateRule',
  'feedbackUpdateRule',
  'feedbackDeleteRule',
  'feedbackSetAiPrice',
  'feedbackDeleteAiPrice',
  'feedbackAddWebSite',
  'feedbackCrawlWebSite',
  'feedbackDeleteWebSite',
  'feedbackSetSemantic',
  'feedbackRebuildSemantic',
])

export function invalidatesPublicFeedback(method: string): boolean {
  return !NON_PUBLIC_WRITES.has(method)
}
