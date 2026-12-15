// Per-DO-instance in-memory cache for Donations' read-mostly public views (campaign listing, campaign detail,
// and public paid donor list). Keyed by SqlStorage so fresh test DBs never leak. Invalidated synchronously via
// plugin.afterWrite whenever campaigns, categories, content, forms, payment accounts, settings, or settlements change.
import type { PublicCampaign, PublicCampaignCard, PublicDonation } from './contract'

export const PUBLIC_DONATIONS_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300'

const MAX_MAP_ENTRIES = 200

export type DonationsPublicCache = {
  listDay?: string
  list?: PublicCampaignCard[]
  campaignsDay?: string
  campaigns: Map<string, PublicCampaign | null>
  donors: Map<string, PublicDonation[]>
}

const caches = new WeakMap<SqlStorage, DonationsPublicCache>()

export function donationsCacheOf(sql: SqlStorage): DonationsPublicCache {
  let entry = caches.get(sql)
  if (!entry) {
    entry = { campaigns: new Map(), donors: new Map() }
    caches.set(sql, entry)
  }
  return entry
}

export function setBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.size >= MAX_MAP_ENTRIES && !map.has(key)) map.clear()
  map.set(key, value)
}

export function invalidateDonationsCache(sql: SqlStorage): void {
  caches.delete(sql)
}

// Writes that never change public campaign pages or paid donor lists (pending checkout, transfer reports, proofs, sessions, ops).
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
  'donationsSetDispatchPaused',
  'donationsRearmJobs',
  'donationsStageAsset',
  'donationsCheckout',
  'donationsExchangeInvoiceCapability',
  'donationsReportTransfer',
  'donationsAttachDonationProof',
  'donationsRevokeInvoiceCapability',
  'donationsOpenStaffProof',
])

export function invalidatesPublicDonations(method: string): boolean {
  return !NON_PUBLIC_WRITES.has(method)
}
