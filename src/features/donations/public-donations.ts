// The public donor list of a campaign page (docs/donations/DESIGN.md §6): real paid donations, anonymous when the gift
// is. Never returns a contact, an invoice id, a capability token or a prayer author. Runs inside the Durable Object.
import type { PublicDonation } from './contract'
import { fromSqlMoney, formatAmount, type Currency } from './money'
import { timezoneOf, yearIn } from './region'
import { donationsCacheOf, setBounded } from './cache'

/** The public name of a donor: an anonymous gift is never named (DESIGN §6, INVENTORY 3.14). */
export const publicDonorName = (name: string, anonim: number) => anonim === 1 ? 'Hamba Allah' : name

export type DonationFilter = { slug?: string | null; year?: number | null; limit?: number }

/**
 * Real paid donations, newest confirmation first (INVENTORY 13.3, 13.5; DESIGN §6 "social proof uses actual public
 * paid donations"). A gift that was reversed, trashed, belongs to a draft campaign or sits on an archival campaign
 * that was never published is not public money and never appears. Anonymous gifts are named "Hamba Allah". The
 * amount is the donor's principal, not the payable total with the bank's unique code.
 */
export function publicDonations(sql: SqlStorage, filter: DonationFilter = {}): PublicDonation[] {
  const limit = Math.min(Math.max(filter.limit ?? 10, 1), 50)
  const slug = filter.slug ?? null
  const cache = donationsCacheOf(sql)
  const key = `${slug ?? '*'}:${filter.year ?? '*'}:${limit}`
  const cached = cache.donors.get(key)
  if (cached) return cached
  const rows = sql.exec<{ name: string; anonim: number; principal: string; currency: Currency; prayer: string; paid_at: number; slug: string; title: string }>(
    `SELECT donations_donations.name, donations_donations.anonim, CAST(donations_donations.principal AS TEXT) AS principal,
       donations_donations.currency, donations_donations.prayer, donations_donations.paid_at,
       donations_campaigns.slug, donations_campaigns.title
     FROM donations_donations JOIN donations_campaigns ON donations_campaigns.id = donations_donations.campaign_id
     WHERE donations_donations.status = 'paid' AND donations_donations.trashed_at IS NULL
       AND donations_campaigns.status IN ('published', 'archived') AND donations_campaigns.published_at IS NOT NULL
       ${slug === null ? '' : 'AND donations_campaigns.slug = ?'}
     ORDER BY donations_donations.paid_at DESC, donations_donations.id DESC
     LIMIT ?`, ...(slug === null ? [limit * 4] : [slug, limit * 4])).toArray()
  const zone = timezoneOf(sql)
  const filtered = filter.year ? rows.filter(row => yearIn(row.paid_at, zone) === filter.year) : rows
  const result = filtered.slice(0, limit).map(row => ({
    name: publicDonorName(row.name, row.anonim),
    amount: formatAmount(fromSqlMoney(row.principal)!, row.currency),
    currency: row.currency,
    campaignSlug: row.slug, campaignTitle: row.title, paidAt: row.paid_at,
    prayer: row.prayer,
  }))
  setBounded(cache.donors, key, result)
  return result
}
