// Pure turnover calculations for Paket B: net goods value, arrived day, and when a purchase becomes ready.
import type { PaymentStatus, ShippingStatus } from './order'
import { addDays, dayIn, dayStart } from './report'

export type NetFacts = {
  subtotal: number
  productDiscount: number
  shippingCost: number
  shippingDiscount: number
  /** Negative when the store subtracts the unique code from the total. */
  uniqueCode: number
  total: number
  /** Combined whole-order refund and per-item refunds (they never overlap). */
  refunds: number
}

/**
 * Net goods value after product discounts, excluding shipping and unique code, capped by total − unique code −
 * shipping paid, with refunds taken off goods first. Returns 0 once money still held is at most shipping paid plus any
 * added unique code (preventing a subtracted unique code from leaving up to Rp999 after a full refund).
 */
export function netOf(facts: NetFacts): number {
  const goods = Math.max(0, facts.subtotal - facts.productDiscount)
  const shippingPaid = Math.max(0, facts.shippingCost - facts.shippingDiscount)
  const held = facts.total - facts.refunds
  if (held <= shippingPaid + Math.max(0, facts.uniqueCode)) return 0
  return Math.max(0, Math.min(goods, facts.total - facts.uniqueCode - shippingPaid) - facts.refunds)
}

export type ArrivalFacts = {
  paymentStatus: PaymentStatus
  shippingStatus: ShippingStatus
  paidAt: number
  /** Latest `delivered` event timestamp, if any. */
  deliveredAt: number | null
  /** Latest shipment `created_at` timestamp, if any. */
  lastShippedAt: number | null
  /** `shopkit_returns.received_at`, if any. */
  returnReceivedAt: number | null
  /** Latest `refunded` event timestamp, if any. */
  refundedAt: number | null
}

/**
 * The store day (YYYY-MM-DD) the order is treated as arrived, or null while still waiting. Never earlier than the
 * paid day (for example Bayar di Tempat paid after delivery).
 */
export function arrivedDay(facts: ArrivalFacts, timeZone: string, arrivalDays: number): string | null {
  if (facts.paymentStatus === 'refund_requested') return null
  let raw: string | null = null
  switch (facts.shippingStatus) {
    case 'delivered':
      raw = facts.deliveredAt === null ? null : dayIn(facts.deliveredAt, timeZone)
      break
    case 'shipped':
      raw = facts.lastShippedAt === null ? null : addDays(dayIn(facts.lastShippedAt, timeZone), arrivalDays)
      break
    case 'none':
      raw = dayIn(facts.paidAt, timeZone)
      break
    case 'return_received':
      raw = facts.returnReceivedAt === null ? null : dayIn(facts.returnReceivedAt, timeZone)
      break
    case 'unshipped':
    case 'packed':
    case 'partial':
      raw = facts.paymentStatus === 'refunded' && facts.refundedAt !== null ? dayIn(facts.refundedAt, timeZone) : null
      break
    default:
      raw = null
  }
  if (raw === null) return null
  const paidDay = dayIn(facts.paidAt, timeZone)
  return raw < paidDay ? paidDay : raw
}

/** Start of the day after the waiting period ends (`arrived + waitDays + 1`), in ms, or null if not arrived. */
export function readyAt(arrived: string | null, timeZone: string, waitDays: number): number | null {
  if (arrived === null) return null
  return dayStart(addDays(arrived, waitDays + 1), timeZone)
}
