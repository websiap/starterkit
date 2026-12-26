// Statistics (SPEC 13): what the storefront's beacon sends and what the admin pages read. Browser-safe.
import type { BlockType } from './contract'
import type { MailTrouble, UnsentMail } from './mail-reason'

/** What is counted: a view of a storefront page or a product page, or a click on a block. `target` is its id. */
export const STAT_KINDS = ['page', 'product', 'block'] as const
export type StatKind = (typeof STAT_KINDS)[number]
export type StatHit = { kind: StatKind; target: number }

export const STAT_PERIODS = [7, 30, 90] as const
export type StatPeriod = (typeof STAT_PERIODS)[number]

/** A beacon's body, or null. */
export function readHit(input: Record<string, unknown> | null): StatHit | null {
  const kind = STAT_KINDS.find((k) => k === input?.kind)
  const target = input?.target
  return kind && typeof target === 'number' && Number.isSafeInteger(target) && target > 0 ? { kind, target } : null
}

/** `?hari=`: 7, 30, or 90 days; anything else is 7. */
export const readPeriod = (value: string | null): StatPeriod => STAT_PERIODS.find((p) => String(p) === value) ?? 7

export type StatDay = { day: string; views: number; clicks: number }
/** `orders`: paid in the period. `sold`: units. `revenue`: what buyers paid, in rupiah. */
export type StatTotals = { views: number; clicks: number; orders: number; sold: number; revenue: number }
export type BlockStat = { id: number; type: BlockType; name: string; clicks: number }
export type ProductStat = { id: number; title: string; deleted: boolean; views: number; orders: number; sold: number; amount: number }
export type Stats = {
  days: StatDay[]
  totals: StatTotals
  /** Most clicked first. `deletedClicks`: clicks on blocks deleted since. Empty for one block's statistics. */
  blocks: BlockStat[]
  deletedClicks: number
  products: ProductStat[]
  /** The block asked for with `?blok=`. */
  block: { id: number; type: BlockType; name: string } | null
}
export type Home = {
  totals: StatTotals; waiting: number; setup: { mail: boolean; payment: boolean; product: boolean }
  /** Email (SPEC 27): what fails now, access emails given up on, and whether the shop's notices reach anybody. */
  mail: MailTrouble | null; unsent: UnsentMail; notices: boolean
}

/** Paid orders per view of the product page, as `12,5%`; a dash without views. */
export const conversion = (p: Pick<ProductStat, 'orders' | 'views'>) =>
  p.views ? `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format((p.orders / p.views) * 100)}%` : '-'
