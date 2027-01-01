// Per-DO-instance in-memory cache for Shopkit's read-mostly storefront data (general settings, footer pages,
// home sections, product lists, catalogs, bundles, static pages, product detail pages). Keyed by SqlStorage so fresh test DBs never leak.
// Invalidated synchronously via plugin.afterWrite (and from alarm/steps writes that mutate orders/stock).
import type { GeneralSettings } from './contract'
import type { StoreBundleCard } from './bundle'
import type { PageLink, StaticPage } from './page'
import type { StoreCard } from './picker'
import type { StorePo } from './po'
import type { ReviewTotal, StoreReviews } from './review'
import type { FeedReport, FeedSettings } from './feed'
import type { SitemapEntry } from './sitemap'
import type { Tracking } from './tracking'
import type { StoreHome, StoreList, StoreProductPage } from './storefront'

export const PUBLIC_STORE_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300'

const MAX_MAP_ENTRIES = 200

export type StorefrontCache = {
  general?: GeneralSettings
  footerPages?: PageLink[]
  tracking?: Tracking
  /** Cached query parameter name for storefront affiliate links; null when off. */
  affiliateQuery?: string | null
  feed?: FeedSettings
  home?: Omit<StoreHome, 'po'>
  bundles?: StoreBundleCard[]
  /** Published PO List periods shown in the store, with their times: readers leave out those not open now. */
  po?: (StorePo & { opensAt: number })[]
  /** Product lists without a search, by category, sort, and page. */
  lists: Map<string, StoreList>
  /** Every card of a catalog, in its order, by slug. */
  catalogs: Map<string, StoreCard[]>
  pages: Map<string, StaticPage | null>
  /** By `<reseller group or anon>:<slug>`. */
  products: Map<string, StoreProductPage | null>
  /** The first page of a product's reviews, by slug. */
  reviews: Map<string, StoreReviews | null>
}

const caches = new WeakMap<SqlStorage, StorefrontCache>()
const orderListCountCaches = new WeakMap<SqlStorage, Map<string, number>>()
const payoutReminderCaches = new WeakMap<SqlStorage, { day: string; count: number | null }>()

export function getPayoutReminderCache(sql: SqlStorage, day: string): { hit: true; count: number | null } | { hit: false } {
  const entry = payoutReminderCaches.get(sql)
  return entry && entry.day === day ? { hit: true, count: entry.count } : { hit: false }
}

export function setPayoutReminderCache(sql: SqlStorage, day: string, count: number | null): void {
  payoutReminderCaches.set(sql, { day, count })
}

export function invalidatePayoutReminder(sql: SqlStorage): void {
  payoutReminderCaches.delete(sql)
}

export function orderListCountCacheOf(sql: SqlStorage): Map<string, number> {
  let map = orderListCountCaches.get(sql)
  if (!map) {
    map = new Map()
    orderListCountCaches.set(sql, map)
  }
  return map
}

export function invalidateOrderListCache(sql: SqlStorage): void {
  orderListCountCaches.delete(sql)
}

export function storefrontCacheOf(sql: SqlStorage): StorefrontCache {
  let entry = caches.get(sql)
  if (!entry) {
    entry = { lists: new Map(), catalogs: new Map(), pages: new Map(), products: new Map(), reviews: new Map() }
    caches.set(sql, entry)
  }
  return entry
}

export function setBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.size >= MAX_MAP_ENTRIES && !map.has(key)) map.clear()
  map.set(key, value)
}

/**
 * After a review changed: new stars on the cached cards, and that product's own pages forgotten. Every other page stays
 * cached, so a busy store does not read its products again for each review.
 */
export function refreshStars(sql: SqlStorage, slug: string, rating: ReviewTotal | null): void {
  const cache = storefrontCacheOf(sql)
  const cards = [...[...cache.lists.values()].map((list) => list.items), ...cache.catalogs.values(), ...(cache.home ? [cache.home.newest, ...cache.home.catalogs.map((c) => c.items)] : [])]
  for (const card of cards.flat()) if (card.slug === slug) card.rating = rating
  for (const key of cache.products.keys()) if (key.endsWith(`:${slug}`)) cache.products.delete(key)
  cache.reviews.delete(slug)
}

export function invalidateStorefrontCache(sql: SqlStorage): void {
  caches.delete(sql)
  orderListCountCaches.delete(sql)
}

// Writes that never affect public storefront pages (sessions, logs, staff notes, abandoned checkouts, print flags).
const NON_STOREFRONT_WRITES = new Set([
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
  'shopkitSignup',
  'shopkitLogin',
  'shopkitLogout',
  'shopkitSaveAccount',
  'shopkitChangeCustomerPassword',
  'shopkitRequestReset',
  'shopkitResetPassword',
  'shopkitLoginAs',
  'shopkitSetCustomerPassword',
  'shopkitSaveStaffAccess',
  'shopkitRecordAbandoned',
  'shopkitDeleteAbandoned',
  'shopkitSetAbandonedReminder',
  'shopkitMarkPrinted',
  'shopkitSaveStaffNote',
  'shopkitSetOrderLabel',
  'shopkitFindOrderLink',
  'shopkitScheduleAlarm',
  'shopkitSendTestEmail',
  'shopkitSaveEmailTemplate',
  'shopkitResetEmailTemplate',
  'shopkitSaveWhatsappTemplate',
  'shopkitDeleteWhatsappTemplate',
  'shopkitSaveLabelSet',
  'shopkitDeleteLabelSet',
  'shopkitResendDigital',
  'shopkitFillPo',
  'shopkitWantPo',
  'shopkitReducePo',
  'shopkitCountPurchase',
  // These change the stars themselves (refreshStars).
  'shopkitSaveReview',
  'shopkitDeleteReview',
  'shopkitReviewAction',
  // Paket B points & rewards never touch storefront pages.
  'shopkitSavePointSettings',
  'shopkitAdjustPoints',
  'shopkitConvertPoints',
  'shopkitSaveReward',
  'shopkitDeleteReward',
  'shopkitOrderRewards',
  'shopkitSaveRewardSchedule',
  'shopkitSaveRewardWindow',
  'shopkitDeleteRewardWindow',
  'shopkitRedeemReward',
  'shopkitCancelRedemption',
  'shopkitActRedemption',
  // Paket B stage 2 balance (not used at checkout yet in 16f).
  'shopkitSaveBalanceSettings',
  'shopkitAdjustBalance',
  // Paket B stage 3 affiliates (16l: saving affiliate settings refreshes storefront cache for the head script's queryCode).
  'shopkitAddAffiliateByStaff',
  'shopkitActAffiliate',
  'shopkitJoinAffiliate',
  'shopkitAgreeAffiliateTerms',
  'shopkitUpdateAffiliatePayout',
  'shopkitRefuseCommission',
  'shopkitAdjustCommission',
  'shopkitCreatePayoutBatch',
  'shopkitCancelPayout',
])

// Writes about orders, buyers, and prices for some of them. They clear the storefront cache (stock may change), but not
// what search engines and catalogs fetch: that may be an hour old (SPEC, "Cost and caching"), and is much to rebuild.
// A new write is not in this list, so it clears both until someone decides otherwise.
const NON_DISCOVERY_WRITES = new Set([
  'shopkitCreateOrder', 'shopkitReportPayment', 'shopkitCancelOrder', 'shopkitRequestRefund',
  'shopkitOrderPaymentAction', 'shopkitOrderStockAction', 'shopkitOrderShippingAction', 'shopkitEditOrder', 'shopkitDuplicateOrder',
  'shopkitSaveDraft', 'shopkitDeleteDraft', 'shopkitFinalizeDraft',
  'shopkitSaveCustomer', 'shopkitDeleteCustomer', 'shopkitApplyReseller', 'shopkitDecideReseller', 'shopkitSaveResellerGroup', 'shopkitDeleteResellerGroup',
  'shopkitSaveDiscount', 'shopkitDeleteDiscount', 'shopkitSaveCourier', 'shopkitDeleteCourier',
  'shopkitSavePo', 'shopkitActPo', 'shopkitFollowPo', 'shopkitDeletePo',
  'shopkitSavePointSettings', 'shopkitAdjustPoints',
  'shopkitSaveReward', 'shopkitDeleteReward', 'shopkitOrderRewards', 'shopkitSaveRewardSchedule',
  'shopkitSaveRewardWindow', 'shopkitDeleteRewardWindow',
  'shopkitRedeemReward', 'shopkitCancelRedemption', 'shopkitActRedemption',
  'shopkitSaveBalanceSettings', 'shopkitAdjustBalance',
  'shopkitSaveAffiliateSettings', 'shopkitAddAffiliateByStaff', 'shopkitActAffiliate',
  'shopkitJoinAffiliate', 'shopkitAgreeAffiliateTerms', 'shopkitUpdateAffiliatePayout',
  'shopkitRefuseCommission', 'shopkitAdjustCommission',
  'shopkitCreatePayoutBatch', 'shopkitCancelPayout',
])

/** What search engines and product catalogs fetch, apart from the storefront's cache: orders do not clear it. */
type DiscoveryCache = { sitemap?: { at: number; entries: SitemapEntry[] }; feed?: { at: number; origin: string; report: FeedReport; file: Uint8Array } }
const discoveries = new WeakMap<SqlStorage, DiscoveryCache>()

export function discoveryCacheOf(sql: SqlStorage): DiscoveryCache {
  let entry = discoveries.get(sql)
  if (!entry) discoveries.set(sql, entry = {})
  return entry
}

// Writes in NON_STOREFRONT_WRITES that still affect `listOrders` filters (`?label=`).
const ORDER_LIST_EXTRA_WRITES = new Set(['shopkitSetOrderLabel', 'shopkitSaveLabelSet', 'shopkitDeleteLabelSet'])

/** After a write method: forgets what it may have changed. */
export function invalidateAfter(sql: SqlStorage, method: string): void {
  if (ORDER_LIST_EXTRA_WRITES.has(method)) invalidateOrderListCache(sql)
  if (PAYOUT_REMINDER_WRITES.has(method)) invalidatePayoutReminder(sql)
  if (!invalidatesStorefront(method)) return
  invalidateStorefrontCache(sql)
  if (!NON_DISCOVERY_WRITES.has(method)) discoveries.delete(sql)
}

const PAYOUT_REMINDER_WRITES = new Set([
  'shopkitSaveGeneral',
  'shopkitSaveBalanceSettings',
  'shopkitSaveAffiliateSettings',
  'shopkitActAffiliate',
  'shopkitUpdateAffiliatePayout',
  'shopkitDeleteCustomer',
  'shopkitRefuseCommission',
  'shopkitAdjustCommission',
  'shopkitCreatePayoutBatch',
  'shopkitCancelPayout',
])

function invalidatesStorefront(method: string): boolean {
  return !NON_STOREFRONT_WRITES.has(method)
}
