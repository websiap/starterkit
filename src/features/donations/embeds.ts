// Embeds, listings and the public fragments (docs/donations/DESIGN.md §6 "Public distribution and analytics",
// INVENTORY 13): stored listing definitions with their four layouts, and the public reads behind the fragments —
// totals, progress, donors and updates. Everything here answers from published campaigns only and never returns a
// contact, an invoice id, a capability token or a prayer author. Runs inside the Durable Object.
import { adminActor } from './accounts'
import { getSetting } from '@/features/settings/read'
import { listingInput, LISTING_STYLES, PROOF_POSITIONS, PROOF_STYLES, type DomainError, type EffectiveProof, type Listing, type ListingInput, type PublicCampaignCard, type PublicDonation, type PublicListing, type PublicTotals } from './contract'
import { publicList } from './campaigns'
import { displayAmount, fromSqlMoney, formatAmount, type Currency } from './money'
import { timezoneOf, yearIn } from './region'
import type { FormType } from './form-meta'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const missing: DomainError = { error: 'Daftar tidak ditemukan.', status: 404 }
const badInput: DomainError = { error: 'Input daftar tidak valid.', status: 400 }

/** The public name of a donor: an anonymous gift is never named (DESIGN §6, INVENTORY 3.14). */
export const publicDonorName = (name: string, anonim: number) => anonim === 1 ? 'Hamba Allah' : name

/** How many "Muat lebih banyak" steps a page number may take: a bounded read, never an unbounded scan. */
const MAX_PAGE = 20

/** The opaque public address of a listing: 16 characters, no row id and no meaning. */
const newListingKey = (): string => {
  const alphabet = '0123456789abcdefghjkmnpqrstuvwxyz'
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map(byte => alphabet[byte % alphabet.length]).join('')
}

type ListingRow = {
  id: number; public_key: string; name: string; style: Listing['style']; source: Listing['source']
  category_id: number | null; category_name: string | null; initial_limit: number; load_more: number
  columns: number; mobile_columns: number; cta: number
}

const LISTING_COLUMNS = `donations_listings.id, donations_listings.public_key, donations_listings.name, donations_listings.style,
  donations_listings.source, donations_listings.category_id, donations_categories.name AS category_name,
  donations_listings.initial_limit, donations_listings.load_more, donations_listings.columns,
  donations_listings.mobile_columns, donations_listings.cta`

const listingOf = (sql: SqlStorage, row: ListingRow): Listing => ({
  id: row.id, key: row.public_key, name: row.name, style: row.style, source: row.source,
  categoryId: row.category_id, categoryName: row.category_name ?? '',
  campaigns: sql.exec<{ id: number; title: string }>(
    `SELECT donations_campaigns.id, donations_campaigns.title FROM donations_listing_campaigns
       JOIN donations_campaigns ON donations_campaigns.id = donations_listing_campaigns.campaign_id
     WHERE donations_listing_campaigns.listing_id = ? ORDER BY donations_listing_campaigns.position, donations_campaigns.id`,
    row.id).toArray(),
  initialLimit: row.initial_limit, loadMore: row.load_more === 1, columns: row.columns, mobileColumns: row.mobile_columns,
  cta: row.cta === 1,
})

/** Every listing definition, newest first. Administrator work. */
export function listings(sql: SqlStorage, userId: number): Listing[] | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  return sql.exec<ListingRow>(
    `SELECT ${LISTING_COLUMNS} FROM donations_listings
       LEFT JOIN donations_categories ON donations_categories.id = donations_listings.category_id
     ORDER BY donations_listings.id DESC`).toArray().map(row => listingOf(sql, row))
}

/** One listing definition. Administrator work. */
export function listingDetail(sql: SqlStorage, userId: number, id: number): Listing | DomainError {
  const actor = adminActor(sql, userId)
  if ('error' in actor) return actor
  const row = sql.exec<ListingRow>(
    `SELECT ${LISTING_COLUMNS} FROM donations_listings
       LEFT JOIN donations_categories ON donations_categories.id = donations_listings.category_id
     WHERE donations_listings.id = ?`, id).toArray()[0]
  return row ? listingOf(sql, row) : missing
}

/**
 * Creates, edits or duplicates a listing (`id` null creates; `copyFrom` names a listing to copy). The public key is
 * minted once and never changes, so an embed already pasted somewhere keeps working; a copy gets its own.
 */
export function saveListing(storage: Storage, userId: number, id: number | null, value: unknown, copyFrom: number | null = null): Listing[] | DomainError {
  const input = listingInput(value)
  if (!input) return badInput
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (input.source === 'category' && !sql.exec<{ id: number }>('SELECT id FROM donations_categories WHERE id = ?', input.categoryId).toArray().length) {
      return { error: 'Pilih kategori yang ada.', status: 400 }
    }
    if (input.source === 'campaigns') {
      const marks = input.campaignIds.map(() => '?').join(', ')
      const found = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM donations_campaigns WHERE id IN (${marks})`, ...input.campaignIds).one()
      if (found.n !== input.campaignIds.length) return { error: 'Ada kampanye yang tidak ditemukan.', status: 400 }
    }
    const now = Date.now()
    let target = id
    if (target === null) {
      if (copyFrom !== null && !sql.exec<{ id: number }>('SELECT id FROM donations_listings WHERE id = ?', copyFrom).toArray().length) return missing
      sql.exec(
        `INSERT INTO donations_listings (public_key, name, style, source, category_id, initial_limit, load_more, columns, mobile_columns, cta, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        newListingKey(), input.name, input.style, input.source, input.categoryId, input.initialLimit,
        input.loadMore ? 1 : 0, input.columns, input.mobileColumns, input.cta ? 1 : 0, now, now)
      target = Number(sql.exec<{ id: number }>('SELECT last_insert_rowid() AS id').one().id)
    } else {
      if (!sql.exec<{ id: number }>('SELECT id FROM donations_listings WHERE id = ?', target).toArray().length) return missing
      sql.exec(
        `UPDATE donations_listings SET name = ?, style = ?, source = ?, category_id = ?, initial_limit = ?, load_more = ?,
           columns = ?, mobile_columns = ?, cta = ?, updated_at = ? WHERE id = ?`,
        input.name, input.style, input.source, input.categoryId, input.initialLimit, input.loadMore ? 1 : 0,
        input.columns, input.mobileColumns, input.cta ? 1 : 0, now, target)
      sql.exec('DELETE FROM donations_listing_campaigns WHERE listing_id = ?', target)
    }
    for (const [position, campaignId] of input.campaignIds.entries()) {
      sql.exec('INSERT INTO donations_listing_campaigns (listing_id, campaign_id, position) VALUES (?, ?, ?)', target, campaignId, position)
    }
    return listings(sql, userId) as Listing[] | DomainError
  })
}

/** Deletes a listing definition. The embed address stops answering; nothing else is touched. */
export function deleteListing(storage: Storage, userId: number, id: number): Listing[] | DomainError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const actor = adminActor(sql, userId)
    if ('error' in actor) return actor
    if (!sql.exec<{ id: number }>('SELECT id FROM donations_listings WHERE id = ?', id).toArray().length) return missing
    sql.exec('DELETE FROM donations_listings WHERE id = ?', id)
    return listings(sql, userId) as Listing[] | DomainError
  })
}

/**
 * A listing as its public embed renders it, or null when the key is unknown. Only published, listed campaigns in a
 * public category appear — the same rule the public listing uses, so an embed can never leak a draft, an unlisted
 * campaign or a private category. `page` is the load-more step; the list is cut to `initialLimit * (page + 1)`.
 */
export function embedListing(sql: SqlStorage, key: string, page: number): PublicListing | null {
  if (!/^[0-9a-z]{16}$/.test(key)) return null
  const row = sql.exec<ListingRow>(
    `SELECT ${LISTING_COLUMNS} FROM donations_listings
       LEFT JOIN donations_categories ON donations_categories.id = donations_listings.category_id
     WHERE donations_listings.public_key = ?`, key).toArray()[0]
  if (!row) return null
  const all = publicList(sql)
  let matching: PublicCampaignCard[]
  if (row.source === 'category') {
    const slug = row.category_id === null ? '' : sql.exec<{ slug: string }>('SELECT slug FROM donations_categories WHERE id = ?', row.category_id).toArray()[0]?.slug ?? ''
    matching = all.filter(card => card.categorySlug === slug)
  } else {
    const order = sql.exec<{ slug: string }>(
      `SELECT donations_campaigns.slug FROM donations_listing_campaigns
         JOIN donations_campaigns ON donations_campaigns.id = donations_listing_campaigns.campaign_id
       WHERE donations_listing_campaigns.listing_id = ? ORDER BY donations_listing_campaigns.position, donations_campaigns.id`,
      row.id).toArray().map(entry => entry.slug)
    const rank = new Map(order.map((slug, index) => [slug, index]))
    matching = all.filter(card => rank.has(card.slug)).sort((a, b) => rank.get(a.slug)! - rank.get(b.slug)!)
  }
  // Without load more the list is exactly its limit: a hand-edited `lanjut` cannot page past it.
  const step = row.load_more === 1 ? Math.min(Math.max(page, 0), MAX_PAGE) : 0
  const shown = matching.slice(0, row.initial_limit * (step + 1))
  return {
    key: row.public_key, name: row.name, style: row.style, columns: row.columns, mobileColumns: row.mobile_columns,
    loadMore: row.load_more === 1, initialLimit: row.initial_limit, step: row.initial_limit, page: Math.max(page, 0),
    cta: row.cta === 1, total: matching.length, campaigns: shown,
  }
}

/** The WIB year of an instant: the fragment's `tahun` filter (INVENTORY 13.3 `year`). */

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
  return filtered.slice(0, limit).map(row => ({
    name: publicDonorName(row.name, row.anonim),
    amount: formatAmount(fromSqlMoney(row.principal)!, row.currency),
    currency: row.currency,
    campaignSlug: row.slug, campaignTitle: row.title, paidAt: row.paid_at,
    prayer: row.prayer,
  }))
}

/**
 * The social proof the listing page shows (PLAN phase 8 item 3): the institution-wide switch and timing, plus the
 * newest confirmed gifts of every public campaign. A campaign's own override applies on its own page only.
 */
export function publicProof(sql: SqlStorage): { proof: EffectiveProof; donations: PublicDonation[] } {
  const delay = Number(getSetting(sql, 'donations.proofDelay'))
  const interval = Number(getSetting(sql, 'donations.proofInterval'))
  const proof: EffectiveProof = {
    enabled: getSetting(sql, 'donations.proofEnabled') === true,
    text: String(getSetting(sql, 'donations.proofText') ?? ''),
    position: PROOF_POSITIONS.find(position => position.value === getSetting(sql, 'donations.proofPosition'))?.value ?? 'bottom-left',
    style: PROOF_STYLES.find(style => style.value === getSetting(sql, 'donations.proofStyle'))?.value ?? 'toast',
    delay: Number.isFinite(delay) ? Math.min(Math.max(Math.round(delay), 3), 120) : 12,
    interval: Number.isFinite(interval) ? Math.min(Math.max(Math.round(interval), 5), 300) : 20,
  }
  return { proof, donations: proof.enabled ? publicDonations(sql, { limit: 12 }) : [] }
}

/** The year an embed's `tahun` segment names, or null when it is not one (a four-digit year inside 2000–2999). */
export function yearOf(value: string): number | null {
  if (!/^\d{4}$/.test(value)) return null
  const year = Number(value)
  return year >= 2000 && year <= 2999 ? year : null
}

/**
 * The totals fragment (INVENTORY 13.3: total collected, donor count, donation count, campaign count, with the year
 * filter). Money is grouped per currency and never added across currencies (DESIGN §3); the collected total is the
 * payable of the confirmed gifts, as on the campaign page.
 */
export function publicTotals(sql: SqlStorage, filter: { slug?: string | null; year?: number | null } = {}): PublicTotals | null {
  const slug = filter.slug ?? null
  if (slug !== null) {
    const campaign = sql.exec<{ id: number; title: string }>(
      `SELECT id, title FROM donations_campaigns WHERE slug = ? AND status IN ('published', 'archived') AND published_at IS NOT NULL`, slug).toArray()[0]
    if (!campaign) return null
  }
  const rows = sql.exec<{ currency: Currency; payable: string; paid_at: number; campaign_id: number }>(
    `SELECT donations_donations.currency, CAST(donations_donations.payable AS TEXT) AS payable, donations_donations.paid_at, donations_donations.campaign_id
     FROM donations_donations JOIN donations_campaigns ON donations_campaigns.id = donations_donations.campaign_id
     WHERE donations_donations.status = 'paid' AND donations_donations.trashed_at IS NULL
       AND donations_campaigns.status IN ('published', 'archived') AND donations_campaigns.published_at IS NOT NULL
       ${slug === null ? '' : 'AND donations_campaigns.slug = ?'}`, ...(slug === null ? [] : [slug])).toArray()
  const zone = timezoneOf(sql)
  const kept = filter.year ? rows.filter(row => yearIn(row.paid_at, zone) === filter.year) : rows
  const byCurrency = new Map<Currency, { collected: bigint; donors: number; campaigns: Set<number> }>()
  for (const row of kept) {
    const entry = byCurrency.get(row.currency) ?? { collected: 0n, donors: 0, campaigns: new Set<number>() }
    entry.collected += fromSqlMoney(row.payable)!
    entry.donors += 1
    entry.campaigns.add(row.campaign_id)
    byCurrency.set(row.currency, entry)
  }
  const title = slug === null ? null
    : sql.exec<{ title: string }>('SELECT title FROM donations_campaigns WHERE slug = ?', slug).toArray()[0]?.title ?? ''
  return {
    year: filter.year ?? null,
    campaign: slug === null || title === null ? null : { slug, title },
    sections: [...byCurrency.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, entry]) => ({
      currency, collected: displayAmount(entry.collected, currency), donors: entry.donors,
      donations: entry.donors, campaigns: entry.campaigns.size,
    })),
  }
}

/** The form type a listing's zakat card looks for: the calculator embed is offered when such a campaign is listed. */
export const zakatCard = (cards: PublicCampaignCard[]): PublicCampaignCard | null =>
  cards.find(card => (card.formType as FormType | null) === 'zakat') ?? null

/** The listing styles, for the admin editor (kept next to the read they belong to). */
export const STYLES = LISTING_STYLES
